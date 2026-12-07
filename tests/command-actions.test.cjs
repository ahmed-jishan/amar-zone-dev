const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { createIncomeReview, saveIncomeReview, undoIncomeReview } = require('@/features/commands/commandIncome')
const { queueSpamReview, spamReviewPending, takeSpamReview } = require('@/features/commands/spamReviewRequest')
const { useMoneyStore } = require('@/features/money/store/moneyStore')
const { gmailAuth } = require('@/lib/mail/gmailAuth')

const money = useMoneyStore.getState
const initial = money()
const bdt = { ...initial.wallets[0], id: 'cash', name: 'Cash', currency: 'BDT', balance: 200, isDefault: true }
const usd = { ...bdt, id: 'dollars', name: 'Dollars', currency: 'USD', balance: 45, isDefault: false }
const moneyKey = 'selfsync-money-v2'

beforeEach(async () => {
  localStorage.clear()
  await useMoneyStore.persist.rehydrate()
  useMoneyStore.setState({ ...initial, wallets: [bdt, usd], transactions: [], selectedWalletId: usd.id }, true)
})

test('one reviewed income posts to the correct currency and changes the ledger and wallet together', () => {
  const review = createIncomeReview({ amount: '1000', currency: 'BDT', date: 'yesterday' }, '2026-12-01')
  assert.equal(review.draft.walletId, bdt.id)
  assert.equal(review.draft.date, '2026-11-30')
  assert.equal(money().transactions.length, 0)
  const saved = saveIncomeReview(review.id, review.draft)
  assert.equal(saved.posting?.id, review.id)
  assert.equal(money().transactions.length, 1)
  assert.equal(money().wallets.find(wallet => wallet.id === bdt.id).balance, 1200)
  assert.equal(money().wallets.find(wallet => wallet.id === usd.id).balance, 45)
  const stored = localStorage.getItem(moneyKey)
  assert.match(saveIncomeReview(review.id, review.draft).error, /already saved/)
  assert.equal(localStorage.getItem(moneyKey), stored)
  assert.equal(undoIncomeReview(saved.posting), null)
  assert.equal(money().transactions.length, 0)
  assert.equal(money().wallets.find(wallet => wallet.id === bdt.id).balance, 200)
})

test('command entry rejects stale currency and undo rejects an edited posting', () => {
  const review = createIncomeReview({ amount: '12.30', currency: 'BDT', date: 'today' })
  useMoneyStore.setState({ wallets: [{ ...bdt, currency: 'EUR' }, usd] })
  assert.deepEqual(saveIncomeReview(review.id, review.draft), { issue: 'currency' })
  assert.equal(money().transactions.length, 0)
  useMoneyStore.setState({ wallets: [bdt, usd] })
  const saved = saveIncomeReview(review.id, review.draft)
  assert.ok(saved.posting)
  assert.equal(money().updateTransaction(saved.posting.id, { note: 'Reviewed later' }), null)
  assert.match(undoIncomeReview(saved.posting), /changed/)
  assert.equal(money().transactions[0].note, 'Reviewed later')
  assert.equal(money().wallets[0].balance, 212.30)
})

test('Spam handoff is one-use and cannot follow a different or reconnected mailbox', t => {
  const a = { id: 'a', email: 'a@example.test' }, b = { id: 'b', email: 'b@example.test' }
  let lease = new AbortController(), now = 1000
  t.mock.method(gmailAuth, 'signalFor', () => lease.signal)
  t.mock.method(Date, 'now', () => now)
  queueSpamReview(a)
  assert.equal(spamReviewPending(), true)
  assert.equal(takeSpamReview(a), 'open')
  assert.equal(takeSpamReview(a), 'none')
  queueSpamReview(a)
  assert.equal(takeSpamReview(b), 'expired')
  assert.equal(takeSpamReview(a), 'none')
  queueSpamReview(a)
  lease.abort(); lease = new AbortController()
  assert.equal(takeSpamReview(a), 'expired')
  queueSpamReview(a)
  now += 30_001
  assert.equal(takeSpamReview(a), 'expired')
})
