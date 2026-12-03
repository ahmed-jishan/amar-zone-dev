const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createTransactionDraft, entryIsDirty, transactionEditIssue, validateTransactionDraft, walletCode } = require('@/features/money/transactionEntry')

const today = '2026-12-03'
const cash = { id: 'cash', name: 'Cash', currency: 'BDT' }
const bank = { id: 'bank', name: 'Bank', currency: 'USD' }
const wallets = [cash, bank]
const original = {
  id: 'posting', type: 'income', category: 'gift', amount: 0.1 + 0.2, walletId: 'bank', note: 'Original note',
  date: today, status: 'completed', createdAt: `${today}T10:00:00.000Z`, isRecurring: true, recurringInterval: 'monthly', tags: ['reference'],
}

test('new entries start with no amount and a neutral category; amounts require a known wallet', () => {
  const draft = createTransactionDraft(wallets, today, undefined, undefined, 'income')
  assert.equal(draft.amount, '')
  assert.equal(draft.category, 'other-income')
  assert.equal(draft.walletId, '')
  assert.deepEqual(validateTransactionDraft(draft, wallets, today), { issue: 'wallet' })
  assert.equal(createTransactionDraft([cash], today).walletId, 'cash')
  const removed = createTransactionDraft([cash], today, 'removed-wallet')
  assert.equal(removed.walletId, 'removed-wallet')
  assert.deepEqual(validateTransactionDraft({ ...removed, amount: '25' }, [cash], today), { issue: 'wallet' })
  assert.equal(walletCode({ currency: ' bdt ' }), 'BDT')
  assert.equal(walletCode({ currency: '$' }), undefined)
})

test('positive exact cents and Bangla digits validate; invalid or future recorded dates do not', () => {
  const draft = createTransactionDraft(wallets, today, 'cash')
  const valid = { ...draft, amount: '\u09e7\u09e8.\u09eb', note: '  Market  ' }
  assert.deepEqual(validateTransactionDraft(valid, wallets, today), { value: {
    type: 'expense', category: 'other', amount: 12.5, date: today, note: 'Market', isRecurring: false, walletId: 'cash',
  } })
  for (const amount of ['', '0', '\u09e6', '-1', '1e3', '3.125', '1.2.3', '1,000', '90071992547409.90']) {
    assert.deepEqual(validateTransactionDraft({ ...valid, amount }, wallets, today), { issue: 'amount' }, amount)
  }
  assert.deepEqual(validateTransactionDraft({ ...valid, date: '2026-02-29' }, wallets, today), { issue: 'date' })
  assert.deepEqual(validateTransactionDraft({ ...valid, date: '2026-12-04' }, wallets, today), { issue: 'future' })
  assert.deepEqual(validateTransactionDraft({ ...valid, category: 'gift' }, wallets, today), { issue: 'category' })
})

test('wallet removal or a different currency cannot silently reinterpret draft digits', () => {
  const initial = createTransactionDraft(wallets, today, 'cash')
  const draft = { ...initial, amount: '50', walletId: 'bank' }
  assert.equal(entryIsDirty(initial, initial), false)
  assert.equal(entryIsDirty(draft, initial), true)
  assert.deepEqual(validateTransactionDraft(draft, [cash], today), { issue: 'wallet' })
  assert.deepEqual(validateTransactionDraft(draft, wallets, today), { issue: 'currency' })
  assert.equal(validateTransactionDraft({ ...draft, amountCurrency: 'USD' }, wallets, today).value.amount, 50)
  assert.equal(validateTransactionDraft(draft, [cash, { ...bank, currency: 'bdt' }], today).value.walletId, 'bank')
})

test('editing verifies the exact live row and original wallet, without reclassifying linked records', () => {
  const draft = createTransactionDraft(wallets, today, 'cash', original)
  assert.equal(draft.walletId, 'bank')
  assert.equal(draft.amountCurrency, 'USD')
  assert.equal(draft.amount, '0.30')
  assert.equal(transactionEditIssue(original, original, 'USD', wallets), undefined)
  assert.equal(transactionEditIssue(original, { ...original, amount: 55 }, 'USD', wallets), 'stale')
  assert.equal(transactionEditIssue(original, undefined, 'USD', wallets), 'stale')
  assert.equal(transactionEditIssue(original, original, 'USD', [cash]), 'originalWallet')
  assert.equal(transactionEditIssue(original, original, 'USD', [cash, { ...bank, currency: 'BDT' }]), 'originalWallet')
  const linked = { ...original, category: 'transfer' }
  assert.equal(transactionEditIssue(linked, linked, 'USD', wallets), 'linked')
  const { value } = validateTransactionDraft({ ...draft, note: 'Updated note' }, wallets, today, original)
  assert.equal(value.amount, 0.3)
  assert.equal(value.isRecurring, true)
  assert.equal('tags' in value || 'status' in value || 'createdAt' in value || 'recurringInterval' in value, false)
})
