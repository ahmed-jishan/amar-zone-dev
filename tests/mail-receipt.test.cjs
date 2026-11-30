const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { gmailAuth } = require('@/lib/mail/gmailAuth')
const transport = require('@/lib/mail/gmailRequest')
const { openMail } = require('@/lib/mail/mailbox')
const { collectBackupPayload } = require('@/lib/backup/collector')
const { useMoneyStore } = require('@/features/money/store/moneyStore')
const { receiptHints, openReceiptReview } = require('@/features/mail/receipt')

const state = useMoneyStore.getState, moneyKey = 'selfsync-money-v2'
const message = 'private-provider-message-id'
const draft = { amount: '৪.২৫', currency: 'BDT', date: '2024-02-29', category: 'utilities', walletId: 'default', paid: true }
const hints = (body, truncated = false) => receiptHints({ body, truncated, subject: 'Paid: USD 90', snippet: 'Payment date: 2027-11-12', date: Date.now() })
const blank = { amount: '', currency: '', date: '' }
beforeEach(async () => { localStorage.clear(); await useMoneyStore.persist.rehydrate() })

// Mock only the authenticated mailbox and transport. openMail still issues the real lease-bound, frozen detail.
function mailbox(t) {
  const a = { id: 'private-account-a', email: 'a@example.test' }, b = { id: 'private-account-b', email: 'b@example.test' }
  let active = a, lease = new AbortController()
  const check = account => { if (account.id !== active.id || account.email !== active.email) throw Error('Inactive account') }
  t.mock.method(gmailAuth, 'current', () => active)
  t.mock.method(gmailAuth, 'signalFor', account => { check(account); return lease.signal })
  t.mock.method(gmailAuth, 'credential', account => { check(account); return 'fixture-only-credential' })
  t.mock.method(transport, 'gmailRequest', async (account, path) => {
    check(account); assert.ok(path.startsWith(`/messages/${message}?format=full`))
    return { id: message, threadId: 'private-thread', labelIds: ['INBOX'], snippet: 'private preview', payload: {
      mimeType: 'text/plain', headers: [{ name: 'Subject', value: 'private subject' }, { name: 'From', value: 'sender@example.test' }],
      body: { data: Buffer.from('private body\nTotal paid: USD 12.50\nPayment date: 2026-10-14').toString('base64url') },
    } }
  })
  return { a, b, read: () => openMail(active, message), switchTo(account) { lease.abort(); active = account; lease = new AbortController() } }
}

test('receipt hints: use only a labelled paid total with clear currency and an explicit, valid payment date', () => {
  assert.deepEqual(hints('Subtotal: USD 9.00\nTotal paid: USD 10.50\nPaid on: 2024-02-29'), { amount: '10.50', currency: 'USD', date: '2024-02-29' })
  assert.deepEqual(hints('পরিশোধিত মোট ৳৪৮.২৫\nপরিশোধের তারিখ: ২০২৬-১১-২৯'), { amount: '48.25', currency: 'BDT', date: '2026-11-29' })
  assert.deepEqual(hints('Amount paid: 2.75 EUR'), { amount: '2.75', currency: 'EUR', date: '' })
  for (const body of ['Invoice total: USD 7\nDue date: 2026-01-01', 'Paid: $12.50\nPayment date: 04/05/26',
    'Amount paid: USD 10\nTotal paid: BDT 1100', 'Total paid: BDT 1,100', 'Total paid: BDT 1.234', 'Paid: USD 0',
    'Amount paid: -4 GBP', 'Paid: 100', 'Total paid: USD 1e6', 'Payment date: 2027-02-29',
    'Paid on: 2026-02-27\nPayment date: 2026-02-28', 'Payment pending\nPaid: USD 9\nPaid on: 2026-01-01',
    '----- Forwarded message -----\nTotal paid: USD 19', 'Quoted\n> older\nTotal paid: GBP 2', '']) {
    assert.deepEqual(hints(body), blank, body)
  }
  assert.deepEqual(hints('Paid: GBP 20\nDate paid: 2026-01-01', true), blank)
})

test('receipt review: opening, cancelling, reader lock/unmount and reactivating the same mailbox cannot post stale mail', async t => {
  const f = mailbox(t), mail = await f.read(), life = new AbortController()
  const before = state(), writes = t.mock.method(localStorage, 'setItem')
  const review = openReceiptReview(f.a, mail, life.signal)
  assert.deepEqual(review.hints, { amount: '12.50', currency: 'USD', date: '2026-10-14' })
  assert.equal(openReceiptReview(f.b, mail, life.signal), null)
  assert.equal(openReceiptReview(f.a, { ...mail }, life.signal), null)
  life.abort()
  assert.match(review.save(draft, false), /Reopen/)
  assert.equal(openReceiptReview(f.a, mail, life.signal), null)
  const second = openReceiptReview(f.a, mail, new AbortController().signal)
  f.switchTo(f.b); f.switchTo(f.a)
  assert.match(second.save(draft, false), /Reopen/)
  assert.equal(openReceiptReview(f.a, mail, new AbortController().signal), null)
  const reopened = await f.read()
  t.mock.method(gmailAuth, 'signalFor', () => { throw Error('Session just expired') })
  assert.equal(openReceiptReview(f.a, reopened, new AbortController().signal), null)
  assert.equal(state(), before); assert.equal(writes.mock.callCount(), 0)
})

test('receipt review: no confirmation, invalid input, wallet mismatch, insufficient funds and storage failures do not debit or poison a retry', async t => {
  const f = mailbox(t), review = openReceiptReview(f.a, await f.read(), new AbortController().signal)
  const before = state(), writes = t.mock.method(localStorage, 'setItem')
  for (const [change, reason] of [[{ paid: false }, /Confirm/], [{ amount: '2.999' }, /amount/], [{ amount: '-2' }, /amount/],
    [{ amount: '2e5' }, /amount/], [{ amount: '০' }, /amount/], [{ date: '2026-02-29' }, /date/], [{ date: '2999-12-31' }, /date/],
    [{ walletId: '' }, /wallet/], [{ walletId: 'removed' }, /wallet/], [{ currency: 'USD' }, /currency/], [{ currency: 'bdt' }, /currency/],
    ...['transfer', 'adjustment', 'loan-repayment', 'salary', 'bogus'].map(category => [{ category }, /category/]), [{}, /Insufficient/]]) {
    assert.match(review.save({ ...draft, ...change }, false), reason)
  }
  const hydration = t.mock.method(useMoneyStore.persist, 'hasHydrated', () => false)
  assert.match(review.save(draft, false), /unavailable/); hydration.mock.restore()
  assert.equal(review.alreadyRecorded(), false); assert.equal(state(), before); assert.equal(writes.mock.callCount(), 0)
  assert.equal(state().reconcileWalletBalance('default', 10), null)
  const funded = state(), bytes = localStorage.getItem(moneyKey)
  writes.mock.mockImplementationOnce(() => { throw Error('Quota') })
  assert.match(review.save(draft, false), /Not saved: Money/)
  assert.equal(state(), funded); assert.equal(localStorage.getItem(moneyKey), bytes); assert.equal(review.alreadyRecorded(), false)
  assert.equal(review.save(draft, false), null); assert.equal(state().wallets[0].balance, 5.75)
})

test('receipt review: only the edited expense reaches the chosen wallet and backup; double submits and reopened messages are account scoped', async t => {
  const f = mailbox(t), mail = await f.read(), life = new AbortController()
  assert.equal(state().addWallet({ ...state().wallets[0], name: 'Card', currency: 'USD', balance: 50, isDefault: false }), null)
  const walletId = state().wallets.at(-1).id, approved = { ...draft, walletId, currency: 'USD', category: 'shopping', note: mail.body, tags: [mail.id], receiptUrl: mail.from }
  const review = openReceiptReview(f.a, mail, life.signal), another = openReceiptReview(f.a, await f.read(), life.signal)
  const writes = t.mock.method(localStorage, 'setItem')
  const unsub = useMoneyStore.subscribe(() => { assert.match(another.save(approved, false), /already been recorded/) })
  assert.equal(review.save(approved, false), null); unsub()
  assert.match(review.save(approved, false), /already been recorded/)
  const reopened = openReceiptReview({ ...f.a }, await f.read(), life.signal)
  assert.equal(reopened.alreadyRecorded(), true); assert.match(reopened.save(approved, false), /already been recorded/)
  assert.equal(writes.mock.callCount(), 1); assert.equal(state().wallets[0].balance, 0); assert.equal(state().wallets.at(-1).balance, 45.75)
  const row = state().transactions[0]
  assert.deepEqual(row, { id: row.id, createdAt: row.createdAt, type: 'expense', isRecurring: false, status: 'completed',
    walletId, amount: 4.25, category: 'shopping', date: '2024-02-29' })
  const backup = collectBackupPayload({ money: true })
  assert.deepEqual(backup.money.transactions[0], row); assert.equal(localStorage.length, 1)
  assert.doesNotMatch(JSON.stringify(backup) + localStorage.getItem(moneyKey), /private|example\.test|credential|receiptUrl|Total paid/)
  f.switchTo(f.b)
  const other = openReceiptReview(f.b, await f.read(), life.signal)
  assert.equal(other.alreadyRecorded(), false); assert.equal(other.save(approved, false), null)
  f.switchTo(f.a)
  assert.equal(openReceiptReview(f.a, await f.read(), life.signal).alreadyRecorded(), true)
  assert.equal(state().wallets.at(-1).balance, 41.5)
})
