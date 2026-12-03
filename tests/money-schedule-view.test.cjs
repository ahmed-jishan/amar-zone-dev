const { test } = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { getUpcomingSchedule } = require('@/features/money/recurring')
const { useMoneyStore } = require('@/features/money/store/moneyStore')

const css = require.extensions['.css']
const { scheduleWindow, scheduleDateLabel, ScheduleTotals, ScheduleReviewDialog, sumScheduleByCurrency, ScheduleActions } = (() => {
  require.extensions['.css'] = () => {}
  try { return require('@/features/money/components/UpcomingMoneyTimeline') } finally {
    if (css) require.extensions['.css'] = css; else delete require.extensions['.css']
  }
})()
const { SchedulePlanRows } = require('@/features/money/components/RecurringManager')

const day = '2025-03-08'
const start = new Date(`${day}T12:00:00`)
const wallets = [{ id: 'bdt', name: 'Local cash', currency: 'BDT' }, { id: 'usd', name: 'Dollar account', currency: 'USD' }]
const bill = (id, extra = {}) => ({ id, name: id, category: 'utilities', amount: 0.3, billingCycle: 'weekly', nextBillingDate: day, status: 'active', walletId: 'usd', ...extra })
const template = (id, extra = {}) => ({ id, category: 'other', note: id, type: 'expense', amount: 0.1, interval: 'daily', nextDate: day, status: 'active', walletId: 'bdt', ...extra })
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props))

test('calendar windows include today and end on the explicit calendar date', () => {
  assert.equal(scheduleWindow(day).daysAhead, 30)
  assert.equal(scheduleWindow(day).end, '2025-04-06')
  assert.equal(scheduleWindow('2028-02-27').end, '2028-03-27')
  assert.equal(scheduleWindow('2028-02-27', true).daysAhead, 3)
  assert.equal(scheduleWindow('2028-02-27', true).end, '2028-02-29')
})

test('the summary counts every in-window occurrence, separately by direction and currency', () => {
  const items = getUpcomingSchedule({ wallets, fromDate: start, daysAhead: 30,
    subscriptions: [bill('Internet', { nextBillingDate: '2025-03-06' })],
    recurringTemplates: [template('Daily expense'), template('Weekly income', { type: 'income', category: 'salary', amount: 0.2, interval: 'weekly' })],
  })
  assert.equal(items.filter(item => item.date < day).length, 1)
  const inWindow = items.filter(item => item.date >= day)
  assert.equal(inWindow.length, 39)
  assert.deepEqual(sumScheduleByCurrency(inWindow), {
    totals: [['BDT', { incoming: 100n, outgoing: 300n }], ['USD', { incoming: 0n, outgoing: 120n }]], uncounted: 0,
  })
  const html = render(ScheduleTotals, { items: inWindow, language: 'en' })
  assert.match(html, /Incoming.*1\.00 BDT/)
  assert.match(html, /Outgoing.*3\.00 BDT/)
  assert.match(html, /Outgoing.*1\.20 USD/)
})

test('currency-less bills stay out of totals even if all current wallets share one currency', () => {
  const singleCurrency = [wallets[1]]
  const subscriptions = [bill('Unknown', { walletId: undefined }), bill('Orphaned', { walletId: 'missing' }), bill('Bound')]
  const items = getUpcomingSchedule({ wallets: singleCurrency, subscriptions, recurringTemplates: [], fromDate: start, daysAhead: 1 })
  assert.deepEqual(sumScheduleByCurrency(items), { totals: [['USD', { incoming: 0n, outgoing: 30n }]], uncounted: 2 })
  const html = render(SchedulePlanRows, { plans: subscriptions, items, wallets: singleCurrency, today: day, language: 'en' })
  assert.equal((html.match(/Currency not assigned/g) || []).length, 2)
  assert.equal((html.match(/Bind wallet/g) || []).length, 2)
  assert.equal((html.match(/Log as paid/g) || []).length, 1)
})

test('minor-unit totals remain exact beyond the safe integer size of a number', () => {
  const recurringTemplates = [template('Large 1', { amount: 46000000000000 }), template('Large 2', { amount: 46000000000000 }), template('Cent', { amount: 0.01 })]
  const items = getUpcomingSchedule({ wallets, recurringTemplates, subscriptions: [], fromDate: start, daysAhead: 1 })
  assert.deepEqual(sumScheduleByCurrency(items).totals, [['BDT', { incoming: 0n, outgoing: 9200000000000001n }]])
})

test('all active and paused bills are reachable, and only a due head exposes occurrence actions', () => {
  const subscriptions = Array.from({ length: 14 }, (_, i) => bill(`Plan ${i + 1}`, { nextBillingDate: i === 0 ? day : '2025-03-09', status: i < 7 ? 'active' : 'paused' }))
  const items = getUpcomingSchedule({ wallets, subscriptions, recurringTemplates: [], fromDate: start, daysAhead: 30 })
  const html = render(SchedulePlanRows, { plans: subscriptions, items, wallets, today: day, language: 'en', onCreateTask: () => {} })
  assert.match(html, /Active \(7\)/)
  assert.match(html, /Paused \(7\)/)
  assert.match(html, /Plan 7</)
  assert.match(html, /Plan 14</)
  assert.equal((html.match(/Create task/g) || []).length, 14)
  assert.equal((html.match(/Log as paid/g) || []).length, 1)
  assert.equal((html.match(/Skip occurrence/g) || []).length, 1)
  const future = items.find(item => !item.isNext)
  assert.equal(render(ScheduleActions, { plan: future.source, item: future, wallet: wallets[1], language: 'en', onReview: () => {} }), '')
})

test('review opens read-only; rejected and stale confirmations never report success', () => {
  const state = useMoneyStore.getState
  const wallet = state().wallets[0]
  const dueDate = '2020-03-08'
  assert.equal(state().addRecurringTemplate({ type: 'income', category: 'salary', note: 'Reviewed payout', amount: 12.34,
    walletId: wallet.id, interval: 'yearly', nextDate: dueDate, status: 'active' }), null)
  const initial = state()
  const item = getUpcomingSchedule(initial).find(row => row.isNext)
  const key = 'selfsync-money-v2'
  const bytes = localStorage.getItem(key)
  let confirmed = 0
  const props = { review: { action: 'record', item, wallet }, wallets: initial.wallets, language: 'en', onDismiss: () => {}, onSave: () => confirmed++ }
  const html = render(ScheduleReviewDialog, props)
  assert.match(html, /role="alertdialog"/)
  assert.match(html, /Log as received/)
  assert.match(html, /Reviewed payout/)
  assert.match(html, /12\.34 BDT/)
  assert.match(html, /Cash \(BDT\)/)
  assert.ok(html.includes(scheduleDateLabel(dueDate, 'en')))
  assert.match(html, /Record date/)
  assert.match(html, /does not transfer money/i)
  assert.equal(localStorage.getItem(key), bytes)

  let tree
  function Capture() { tree = ScheduleReviewDialog(props); return null }
  render(Capture)
  const button = React.Children.toArray(tree.props.footer.props.children).find(child => React.isValidElement(child) && child.props.children === 'Confirm record')
  const save = localStorage.setItem
  try {
    localStorage.setItem = () => { throw new Error('Storage unavailable') }
    button.props.onClick()
  } finally { localStorage.setItem = save }
  assert.equal(confirmed, 0)
  assert.equal(state(), initial)
  assert.equal(localStorage.getItem(key), bytes)

  button.props.onClick()
  assert.equal(confirmed, 1)
  assert.equal(state().wallets[0].balance, 12.34)
  assert.equal(state().transactions[0].date, dueDate)
  assert.equal(state().transactions[0].note, 'Reviewed payout')
  const saved = localStorage.getItem(key)
  button.props.onClick()
  assert.equal(confirmed, 1)
  assert.equal(state().transactions.length, 1)
  assert.equal(localStorage.getItem(key), saved)
})
