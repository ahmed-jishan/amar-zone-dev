const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { useMoneyStore } = require('@/features/money/store/moneyStore')
const { getUpcomingSchedule } = require('@/features/money/recurring')
const { cents } = require('@/features/money/ledger')
const { todayISO } = require('@/features/money/utils')
const { buildBackupEnvelope, collectBackupPayload, parsePortableBackup, restoreBackup } = require('@/lib/backup')

process.env.TZ = 'America/New_York'

const state = useMoneyStore.getState
const initial = useMoneyStore.getInitialState()
const key = 'selfsync-money-v2'
const cash = initial.wallets[0]
const local = date => new Date(`${date}T23:45:00`)
const balance = (id = cash.id) => state().wallets.find(wallet => wallet.id === id).balance
const ok = result => assert.equal(result, null)
const bill = (id, date = todayISO(), fields = {}) => ({ id, name: id, amount: 100, category: 'utilities', billingCycle: 'monthly',
  nextBillingDate: date, status: 'active', walletId: cash.id, ...fields })
const plan = (id, date = todayISO(), fields = {}) => ({ id, type: 'expense', amount: 100, category: 'food', interval: 'daily',
  note: 'Daily groceries', nextDate: date, status: 'active', walletId: cash.id, ...fields })
const fixture = (fields = {}) => getUpcomingSchedule({ subscriptions: [], recurringTemplates: [], wallets: [cash], ...fields })
const review = () => getUpcomingSchedule(state()).filter(item => item.isNext)
const recorded = item => state().transactions.find(row => row.id === item.id)
const addWallet = (currency, opening = 0) => {
  ok(state().addWallet({ ...cash, name: `${currency} bank`, currency, balance: opening, isDefault: false }))
  return state().wallets.at(-1).id
}
function rejected(operation, expected) {
  const before = state(), bytes = localStorage.getItem(key)
  assert.match(operation(), expected)
  assert.equal(state(), before, 'rejection must not publish a changed wallet, plan or ledger')
  assert.equal(localStorage.getItem(key), bytes, 'rejection must not write any persistent records')
}

beforeEach(async () => {
  localStorage.clear()
  await useMoneyStore.persist.rehydrate()
  useMoneyStore.setState(initial, true)
})

test('all nine 100 BDT bills total 900 in the exact 30-day window without merging other currencies or overdue balances', () => {
  const usd = { ...cash, id: 'foreign', currency: 'USD', isDefault: false }
  const subscriptions = Array.from({ length: 8 }, (_, i) => bill(`BDT ${i}`, `2026-10-${15 + i}`, { billingCycle: 'yearly' }))
  subscriptions.push(bill('ninth', '2026-11-13'), bill('outside', '2026-11-14'), bill('paid later', '2026-10-14', { billingCycle: 'yearly' }),
    bill('foreign bill', '2026-10-17', { walletId: usd.id, amount: 99.21 }), bill('legacy', '2026-10-18', { walletId: undefined }),
    bill('paused', '2026-10-18', { status: 'paused' }), bill('cancelled', '2026-10-18', { status: 'cancelled' }))
  const items = fixture({ subscriptions, wallets: [cash, usd], fromDate: local('2026-10-15') })
  const planned = items.filter(item => item.date >= '2026-10-15')
  const total = currency => planned.filter(item => item.currency === currency).reduce((sum, item) => sum + cents(item.amount), 0) / 100
  assert.equal(total('BDT'), 900)
  assert.equal(total('USD'), 99.21)
  assert.equal(planned.length, 11)
  assert.equal(planned.find(item => item.title === 'legacy').currency, undefined)
  assert.equal(planned.at(-1).date, '2026-11-13')
  assert.equal(planned.find(item => item.title === 'ninth').source, subscriptions[8])
  const [overdue] = items.filter(item => item.date < '2026-10-15')
  assert.deepEqual([overdue.title, overdue.isNext, overdue.isDue], ['paid later', true, true])
})

test('daily and weekly plans enumerate local dates across both DST boundaries and surface only one older current head', () => {
  assert.notEqual(local('2026-03-01').getTimezoneOffset(), local('2026-03-30').getTimezoneOffset())
  assert.notEqual(local('2026-10-25').getTimezoneOffset(), local('2026-11-23').getTimezoneOffset())
  for (const [start, last] of [['2026-03-01', '2026-03-30'], ['2026-10-25', '2026-11-23']]) {
    const daily = plan('old daily', '1800-01-01')
    const weekly = bill('weekly', start, { billingCycle: 'weekly' })
    const items = fixture({ recurringTemplates: [daily], subscriptions: [weekly], fromDate: local(start) })
    const days = items.filter(item => item.kind === 'recurring')
    assert.equal(days.length, 31)
    assert.deepEqual([days[0].date, days[0].isNext, days[0].isDue], ['1800-01-01', true, true])
    assert.deepEqual([days[1].date, days[1].isNext, days[1].isDue], [start, false, true])
    assert.equal(days.at(-1).date, last)
    assert.equal(new Set(days.map(item => item.id)).size, 31)
    const weeks = items.filter(item => item.kind === 'subscription')
    assert.equal(weeks.length, 5)
    assert.ok(weeks.every(item => local(item.date).getDay() === local(start).getDay()))
    assert.deepEqual(weeks.map(item => item.isNext), [true, false, false, false, false])
  }
  assert.equal(fixture({ recurringTemplates: [plan('bounded', '2026-03-01')], fromDate: local('2026-03-01'), daysAhead: 2 ** 40 }).length, 366)
})

test('month-end and leap-year anchors clamp without drifting or backfilling missed dates', () => {
  const subscriptions = [bill('monthly', '2025-01-31')]
  const recurringTemplates = [plan('yearly', '2024-02-29', { interval: 'yearly' })]
  const items = fixture({ subscriptions, recurringTemplates, fromDate: local('2025-01-31'), daysAhead: 90 })
  assert.deepEqual(items.filter(i => i.kind === 'subscription').map(i => i.date), ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30'])
  assert.deepEqual(items.filter(i => i.kind === 'recurring').map(i => i.date), ['2024-02-29', '2025-02-28'])
  assert.deepEqual(fixture({ recurringTemplates, fromDate: local('2028-02-28'), daysAhead: 3 }).map(i => i.date), ['2024-02-29', '2028-02-29'])
})

test('future, projected, stale, mismatched and paused reviews are refused; skip can advance a reviewed future head without a ledger write', () => {
  ok(state().reconcileWalletBalance(cash.id, 1000))
  ok(state().addSubscription(bill('future bill', '2099-01-01')))
  const future = getUpcomingSchedule({ ...state(), fromDate: local('2099-01-01') })[0]
  assert.equal(future.isDue, true, 'the planner reference is not the store clock')
  rejected(() => state().postScheduleItem(future), /current due/)
  const before = state()
  ok(state().skipScheduleItem(future))
  assert.equal(state().wallets, before.wallets)
  assert.equal(state().transactions, before.transactions)
  assert.equal(state().subscriptions[0].nextBillingDate, '2099-02-01')
  rejected(() => state().skipScheduleItem(future), /changed/)

  ok(state().addRecurringTemplate(plan('due')))
  rejected(() => state().processRecurringTemplates(), /Review/)
  const current = review()[0], projected = getUpcomingSchedule(state()).find(item => !item.isNext)
  rejected(() => state().postScheduleItem({ ...current, amount: 1 }), /changed/)
  rejected(() => state().postScheduleItem({ ...current, source: { ...current.source, interval: 'weekly' } }), /changed/)
  rejected(() => state().skipScheduleItem(projected), /not current/)
  rejected(() => state().postScheduleItem(projected), /not current/)
  ok(state().updateRecurringTemplate(current.source.id, { amount: 0.05 }))
  rejected(() => state().postScheduleItem(current), /changed/)
  const revised = review()[0]
  ok(state().pauseRecurringTemplate(revised.source.id))
  assert.equal(review().length, 0)
  rejected(() => state().processRecurringTemplates([revised]), /changed/)
  rejected(() => state().skipScheduleItem(revised), /changed/)
  ok(state().resumeRecurringTemplate(revised.source.id))
  rejected(() => state().postScheduleItem(revised), /changed/)
})

test('bill debit, completed row and calendar anchor commit once and survive rehydration, backup merge and replacement', async t => {
  ok(state().reconcileWalletBalance(cash.id, 0.3))
  ok(state().addSubscription(bill('January bill', '2024-01-31', { amount: 0.1 })))
  const item = review()[0]
  const staleBytes = localStorage.getItem(key)
  assert.equal(state().transactions.length, 1, 'preview and add do not post')
  const write = t.mock.method(localStorage, 'setItem')
  const off = useMoneyStore.subscribe(next => {
    const saved = JSON.parse(localStorage.getItem(key)).state
    assert.deepEqual(saved.wallets, next.wallets)
    assert.deepEqual(saved.subscriptions, next.subscriptions)
    assert.deepEqual(saved.transactions, next.transactions)
  })
  ok(state().postScheduleItem(item))
  off()
  assert.equal(write.mock.callCount(), 1)
  assert.deepEqual([balance(), recorded(item).date, recorded(item).note, recorded(item).isRecurring], [0.2, '2024-01-31', 'January bill', false])
  assert.deepEqual([state().subscriptions[0].nextBillingDate, state().subscriptions[0].dayOfMonth], ['2024-02-29', 31])
  await useMoneyStore.persist.rehydrate()
  rejected(() => state().postScheduleItem(item), /changed/)

  const envelope = await buildBackupEnvelope(collectBackupPayload({ money: true }))
  const { data } = await parsePortableBackup(JSON.parse(JSON.stringify(envelope)))
  localStorage.setItem(key, staleBytes)
  for (let i = 0; i < 2; i++) assert.equal((await restoreBackup(data, { strategy: 'merge' })).success, true)
  await useMoneyStore.persist.rehydrate()
  assert.equal(state().subscriptions[0].nextBillingDate, '2024-02-29')
  assert.equal(state().transactions.filter(t => t.id === item.id).length, 1)
  assert.equal(balance(), 0.2)

  localStorage.clear()
  assert.equal((await restoreBackup(data, { strategy: 'replace' })).success, true)
  await useMoneyStore.persist.rehydrate()
  assert.equal(useMoneyStore.persist.hasHydrated(), true)
  assert.equal(state().subscriptions[0].walletId, cash.id)
  assert.equal(recorded(item).id, item.id)
  assert.equal(balance(), 0.2)
  rejected(() => state().postScheduleItem(item), /changed/)
  const leap = review()[0]
  ok(state().skipScheduleItem(leap))
  assert.equal(state().subscriptions[0].nextBillingDate, '2024-03-31')
  assert.equal(balance(), 0.2)

  // A stale cursor from a sparse restore may still point to a recorded ledger identity.
  const original = { ...state().subscriptions[0], nextBillingDate: item.date }
  useMoneyStore.setState({ subscriptions: [original] })
  const [duplicate] = getUpcomingSchedule({ ...state(), transactions: [] }).filter(i => i.isNext)
  assert.equal(duplicate.id, item.id)
  assert.ok(!getUpcomingSchedule(state()).some(i => i.id === item.id))
  rejected(() => state().postScheduleItem(duplicate), /already has a ledger entry/)
})

test('reviewed batches are atomic on excess, storage refusal, duplicate scope and stale candidates', t => {
  ok(state().reconcileWalletBalance(cash.id, 0.3))
  ok(state().addRecurringTemplate(plan('one', todayISO(), { amount: 0.1 })))
  ok(state().addRecurringTemplate(plan('two', todayISO(), { amount: 0.21 })))
  const [one, two] = review()
  rejected(() => state().processRecurringTemplates([one, two]), /Insufficient/)
  rejected(() => state().processRecurringTemplates([one, one]), /changed/)
  const deny = t.mock.method(localStorage, 'setItem', () => { throw new DOMException('fixture quota', 'QuotaExceededError') })
  rejected(() => state().processRecurringTemplates([one]), /Not saved/)
  rejected(() => state().postScheduleItem(one), /Not saved/)
  rejected(() => state().skipScheduleItem(one), /Not saved/)
  deny.mock.restore()
  ok(state().postScheduleItem(one))
  assert.equal(balance(), (30 - cents(one.amount)) / 100)
  assert.equal(recorded(one).id, one.id)
  assert.equal(recorded(two), undefined)
  assert.equal(review().find(i => i.source.id === two.source.id).date, two.date)
  rejected(() => state().processRecurringTemplates([one]), /changed/)
})

test('independent same-amount plans post independently without recreating ambiguous historical transactions', async () => {
  ok(state().reconcileWalletBalance(cash.id, 0.3))
  const old = { id: 'old', date: todayISO(), type: 'expense', status: 'completed', category: 'food', amount: 0.1,
    note: 'Daily groceries', isRecurring: true, recurringInterval: 'daily' }
  useMoneyStore.setState({ transactions: [old, ...state().transactions] })
  assert.deepEqual(getUpcomingSchedule(state()), [])
  for (let i = 0; i < 2; i++) ok(state().addRecurringTemplate(plan(`duplicate amount ${i}`, todayISO(), { amount: 0.1 })))
  const [one, two] = review()
  ok(state().postScheduleItem(one))
  rejected(() => state().processRecurringTemplates([two, one]), /changed/)
  ok(state().processRecurringTemplates([two]))
  assert.equal(balance(), 0.1)
  assert.notEqual(recorded(one).id, recorded(two).id)
  assert.equal(state().transactions.find(t => t.id === 'old'), old)
  await useMoneyStore.persist.rehydrate()
  rejected(() => state().processRecurringTemplates([two]), /changed/)
  assert.deepEqual(state().transactions.find(t => t.id === 'old'), old)
})

test('legacy currency may be unambiguous without a wallet, but posting always needs explicit binding', () => {
  const legacyBill = bill('legacy bill', todayISO(), { amount: 0.12, walletId: undefined })
  const legacyTemplate = plan('legacy recurrence', todayISO(), { amount: 0.08, walletId: undefined })
  ok(state().reconcileWalletBalance(cash.id, 1))
  useMoneyStore.setState({ subscriptions: [legacyBill], recurringTemplates: [legacyTemplate] })
  const known = review().find(i => i.kind === 'subscription')
  assert.deepEqual([known.walletId, known.currency], [undefined, 'BDT'])
  rejected(() => state().postScheduleItem(known), /Choose an existing wallet/)
  const usd = addWallet('USD', 1)
  const [dueBill, dueTemplate] = [review().find(i => i.kind === 'subscription'), review().find(i => i.kind === 'recurring')]
  assert.deepEqual([dueBill.currency, dueTemplate.currency], [undefined, undefined])
  rejected(() => state().postScheduleItem(known, usd), /changed/)
  rejected(() => state().processRecurringTemplates([dueTemplate]), /Choose an existing wallet/)
  ok(state().postScheduleItem(dueBill, usd))
  assert.deepEqual([balance(), balance(usd), state().subscriptions[0].walletId], [1, 0.88, usd])
  ok(state().updateRecurringTemplate(legacyTemplate.id, { walletId: usd }))
  rejected(() => state().postScheduleItem(dueTemplate, usd), /changed/)
  ok(state().processRecurringTemplates([review().find(i => i.kind === 'recurring')]))
  assert.equal(balance(usd), 0.8)
  rejected(() => state().updateSubscription(legacyBill.id, { walletId: cash.id }), /USD/)
})

test('new bills require an existing wallet; linked or paused plans prevent deleting empty wallets until explicitly rebound', () => {
  const draft = bill('water', '2099-01-01')
  rejected(() => state().addSubscription({ ...draft, walletId: undefined }), /wallet/)
  rejected(() => state().addSubscription({ ...draft, walletId: 'missing' }), /wallet/)
  rejected(() => state().addSubscription({ ...draft, amount: 0.001 }), /amount/)
  rejected(() => state().addSubscription({ ...draft, nextBillingDate: '2026-02-30' }), /date/)
  const bank = addWallet('BDT')
  ok(state().addSubscription({ ...draft, walletId: bank }))
  const id = state().subscriptions[0].id
  ok(state().pauseSubscription(id))
  rejected(() => state().deleteWallet(bank), /linked records/)
  ok(state().updateSubscription(id, { walletId: cash.id }))
  ok(state().deleteWallet(bank))
  assert.equal(state().subscriptions[0].walletId, cash.id)
  const [orphan] = fixture({ subscriptions: [bill('dangling', '2026-11-01', { walletId: 'gone' })], fromDate: local('2026-11-01') })
  assert.deepEqual([orphan.source.walletId, orphan.walletId, orphan.currency], ['gone', undefined, undefined])
})
