const test = require('node:test')
const assert = require('node:assert/strict')
const { minutesBeforePrayer, selectTodayTasks, selectTodayMail, selectTodayMoney } = require('@/features/home/today')
const { searchTitles } = require('@/components/shared/TabsShellSearchData')

const day = '2026-11-29'
const task = (id, fields = {}) => ({ id, title: `Task ${id}`, status: 'inbox', priority: 'medium', completed: false, dependencies: [], position: 1, ...fields })
const expense = (amount, fields = {}) => ({ id: 't', type: 'expense', amount, date: day, status: 'completed', category: 'food', walletId: 'cash', ...fields })
const cash = [{ id: 'cash', currency: 'BDT' }]
const budget = [{ month: '2026-11', salary: 50000, budgets: { food: 100, rent: 200 } }]

test('Today selects up to three ready tasks and never mutates the task list', () => {
  const tasks = [task('not-yet', { dueDate: '2026-12-01' }), task('inbox'), task('today', { dueDate: day }),
    task('done', { status: 'completed' }), task('also-done', { completed: true }), task('archived', { status: 'archived' }),
    task('open', { status: 'in-progress' }), task('late', { dueDate: '2026-11-28' }), task('blocked', { dueDate: '2026-11-20', dependencies: [{ type: 'requires', taskId: 'open' }] })]
  const ids = tasks.map(t => t.id)
  assert.deepEqual(selectTodayTasks(tasks, day).map(x => x.task.id), ['late', 'open', 'today'])
  assert.deepEqual(tasks.map(t => t.id), ids)
  assert.deepEqual(selectTodayTasks(tasks.filter(t => t.completed || ['archived', 'completed', 'upcoming'].includes(t.status)), day), [])
})

test('time limits require a positive saved estimate and satisfied dependencies', () => {
  const tasks = [task('quick', { priority: 'high', timeEstimate: 15 }), task('unknown'), task('zero', { timeEstimate: 0 }), task('long', { timeEstimate: 16 }),
    task('pending', { dependencies: [{ type: 'blocks', taskId: 'later' }] }), task('later', { timeEstimate: 1 }), task('missing', { dependencies: [{ type: 'requires', taskId: 'absent' }], timeEstimate: 5 }),
    task('prerequisite', { completed: true }), task('unblocked', { timeEstimate: 5, dependencies: [{ type: 'requires', taskId: 'prerequisite' }] })]
  assert.deepEqual(selectTodayTasks(tasks, day, 15).map(({ task }) => task.id), ['quick', 'unblocked'])
  assert.deepEqual(selectTodayTasks(tasks, day, 4), [])
})

test('mail lanes contain only explicitly tracked, active, dated follow-ups; oldest due day wins even over higher priority', () => {
  const follow = (id, lane, fields = {}) => task(id, { mailFollowUp: { lane }, dueDate: day, ...fields })
  const tasks = Object.freeze([
    follow('oldest', 'reply', { priority: 'low', dueDate: '2026-11-01' }), follow('today', 'reply'),
    follow('first', 'reply', { priority: 'high', position: 0 }), follow('b', 'reply', { priority: 'high' }), follow('a', 'reply', { priority: 'high' }),
    follow('blocked', 'waiting', { dependencies: [{ type: 'requires', taskId: 'today' }] }), follow('waiting-late', 'waiting', { dueDate: '2026-11-17' }),
    follow('future', 'reply', { dueDate: '2026-12-01', status: 'in-progress' }), follow('undated', 'waiting', { dueDate: undefined, status: 'overdue' }),
    follow('invalid-date', 'reply', { dueDate: '2026-02-31' }), follow('done', 'waiting', { completed: true }), follow('also-done', 'reply', { status: 'completed' }),
    follow('archived', 'waiting', { status: 'archived' }), follow('unknown-lane', 'other'), task('not-tracked', { dueDate: day, tags: ['mail', 'reply'] }),
  ].map(Object.freeze))
  for (const input of [tasks, [...tasks].reverse()]) {
    const { reply, waiting } = selectTodayMail(input, day)
    assert.deepEqual(reply.map(row => row.task.id), ['oldest', 'first', 'a', 'b', 'today'])
    assert.deepEqual(waiting.map(row => row.task.id), ['waiting-late', 'blocked'])
  }
})

test('mail queue rolls over on the local calendar day; snoozed work cannot reappear in general focus', () => {
  const due = new Date(2026, 10, 29, 0, 5).toISOString()
  const future = new Date(2026, 10, 30, 0, 5).toISOString()
  const tracked = task('tracked', { mailFollowUp: { lane: 'reply' }, dueDate: due, timeEstimate: 5, dependencies: [{ type: 'blocks', taskId: 'blocked' }] })
  const later = task('snoozed', { mailFollowUp: { lane: 'waiting' }, dueDate: future, status: 'in-progress', timeEstimate: 5 })
  const tasks = [tracked, later, task('blocked', { dueDate: day, timeEstimate: 5 }), task('done-mail', { mailFollowUp: { lane: 'reply' }, completed: true }),
    task('ordinary', { dueDate: day, timeEstimate: 5, dependencies: [{ type: 'requires', taskId: 'done-mail' }] })]
  assert.deepEqual(selectTodayMail(tasks, day), { reply: [{ task: tracked, due: day }], waiting: [] })
  assert.deepEqual(selectTodayMail(tasks, '2026-11-30').waiting, [{ task: later, due: '2026-11-30' }])
  for (const minutes of [0, 15]) assert.deepEqual(selectTodayTasks(tasks, day, minutes).map(row => row.task.id), ['ordinary'])
})

test('both mail queue languages offer local actions and expose only encoded task IDs in row links', t => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const MailCard = require('@/features/home/components/TodayMailCard').default
  const id = 'task /?&'
  const source = { accountId: 'mail-account-private', messageId: 'mail-message-private', threadId: 'mail-thread-private' }
  const tasks = [task(id, { dueDate: day, mailFollowUp: { lane: 'reply', source }, notes: 'private notes not for Today' }),
    task('unlinked', { dueDate: '2026-11-28', mailFollowUp: { lane: 'waiting' } }), task('not a mail follow-up', { dueDate: day })]
  t.mock.method(require('@/lib/store/taskStore'), 'useTaskStore', selector => selector({ tasks, canComplete: rowId => rowId !== 'unlinked' }))
  for (const bn of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(MailCard, { today: day, bn }))
    assert.deepEqual(Array.from(html.matchAll(/href="([^"]+)"/g), ([, href]) => href.replace(/\/(?=\?|$)/, '')),
      ['/mail', `/mail?followUp=${encodeURIComponent(id)}`, `/tasks?task=${encodeURIComponent(id)}`, '/tasks?task=unlinked'])
    const labels = bn ? ['উত্তর দিতে হবে', 'উত্তরের অপেক্ষায়', 'সময় পেরিয়েছে', 'সম্পন্ন', 'পিছিয়ে দিন', 'আগামীকাল', 'অন্য তারিখ', 'কথোপকথন খুলুন', 'কাজের বিস্তারিত']
      : ['Needs reply', 'Waiting for reply', 'Overdue', 'Done', 'Snooze', 'Tomorrow', 'Choose a date', 'Open conversation', 'Task details']
    for (const label of labels) assert.ok(html.includes(label), label)
    assert.match(html, /min="2026-11-30"/)
    assert.doesNotMatch(html, /mail-(account|message|thread)-private|private notes|not a mail follow-up/)
  }
})

test('Today links to Replies even when its only linked waiting task is in the future, without exposing mail IDs', t => {
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
  const MailCard = require('@/features/home/components/TodayMailCard').default
  const source = { accountId:'private-box', messageId:'private-letter', threadId:'private-thread' }
  const tasks = [task('future', {dueDate:'2026-12-01',mailFollowUp:{lane:'waiting',source}})]
  t.mock.method(require('@/lib/store/taskStore'), 'useTaskStore', selector => selector({tasks}))
  for (const bn of [false,true]) {
    const html = renderToStaticMarkup(React.createElement(MailCard,{today:day,bn}))
    assert.match(html,/href="\/mail\/?\?view=replies"/)
    assert.match(html,bn ? /নতুন উত্তর দেখুন/ : /Review new replies/)
    assert.doesNotMatch(html,/private-(box|letter|thread)|Task future/)
  }
})

test('the Today mail summary previews only two due rows per lane with an expansion control', t => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const MailCard = require('@/features/home/components/TodayMailCard').default
  const tasks = ['reply', 'waiting'].flatMap(lane => [1, 2, 3].map(position => task(`${lane}-${position}`, { dueDate: day, position, mailFollowUp: { lane } })))
  t.mock.method(require('@/lib/store/taskStore'), 'useTaskStore', selector => selector({ tasks, canComplete: () => true }))
  const html = renderToStaticMarkup(React.createElement(MailCard, { today: day, bn: false }))
  assert.match(html, /aria-expanded="false" aria-controls="today-mail-lanes">Show all follow-ups/)
  assert.match(html, /\?task=reply-2/)
  assert.match(html, /\?task=waiting-2/)
  assert.doesNotMatch(html, /\?task=(reply|waiting)-3/)
})

test('a timestamp just after local midnight is today, not overdue', () => {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'Asia/Dhaka'
    const [item] = selectTodayTasks([task('due', { dueDate: '2026-11-28T18:15:00Z' })], day)
    assert.equal(item.due, day)
    assert.equal(item.rank, 2)
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous }
})

test('prayer-window focus keeps a ten-minute buffer and never assumes missing times or task estimates', () => {
  const now = new Date('2026-11-29T23:50:00+06:00')
  const usable = minutesBeforePrayer('2026-11-30T00:15:00+06:00', now)
  assert.equal(usable, 15)
  assert.deepEqual(selectTodayTasks([task('known', { timeEstimate: 15 }), task('too-long', { timeEstimate: 16 }), task('unknown')], day, usable).map(x => x.task.id), ['known'])
  assert.equal(minutesBeforePrayer('2026-11-29T23:59:00+06:00', now), 0)
  for (const next of [undefined, 'bad', '2026-11-29T23:00:00+06:00']) assert.equal(minutesBeforePrayer(next, now), null)
})

test('daily money uses recorded day and minor units; category caps are not salary or total expenses', () => {
  const rows = [expense(0.1), expense(0.2), expense(4.7, { date: `${day}T08:00:00` }), expense(30, { date: '2026-11-01' }),
    expense(10, { category: 'transport' }), expense(90, { date: '2026-11-30' }), expense(60, { date: '2026-10-29' }), expense(90, { type: 'income' }),
    expense(400, { status: 'pending' }), expense(400, { status: 'cancelled' }), expense(400, { category: 'transfer' }), expense(400, { category: 'adjustment' }),
    expense(400, { category: 'loan-repayment' }), expense(400, { tags: ['loan'] }), expense(400, { tags: ['savings-goal'] })]
  assert.deepEqual(selectTodayMoney(rows, cash, budget, day, 'BDT'), {
    daily: [{ code: 'BDT', amount: 15 }], count: 4, unassigned: 0, budget: { limit: 300, remaining: 265 },
  })
  assert.equal(selectTodayMoney([expense(305)], cash, budget, day, 'BDT').budget.remaining, -5)
  assert.equal(selectTodayMoney([], cash, [{ month: '2026-11', salary: 500, budgets: {} }], day, 'BDT').budget, null)
})

test('no spending recorded is distinct from an unknown currency or a mixed-currency budget', () => {
  assert.deepEqual(selectTodayMoney([], cash, [], day, 'BDT'), { daily: [], count: 0, unassigned: 0, budget: null })
  const rows = [expense(100), expense(4, { walletId: 'usd' }), expense(2, { walletId: 'deleted' })]
  const result = selectTodayMoney(rows, [...cash, { id: 'usd', currency: 'USD' }], budget, day, 'BDT')
  assert.deepEqual(result.daily, [{ code: 'BDT', amount: 100 }, { code: 'USD', amount: 4 }])
  assert.equal(result.unassigned, 1)
  assert.equal(result.budget.remaining, null)
  assert.equal(selectTodayMoney([expense(7, { walletId: undefined })], cash, budget, day, 'BDT').budget.remaining, null)
})

test('global search returns only actionable title matches; never private notes, credentials or bodies', () => {
  const note = (id, fields = {}) => ({ id, title: 'Find me', type: 'text', ...fields })
  const notes = [note('a/b'), note('p', { type: 'password' }), note('malformed', { password: 'secret' }),
    note('old', { archivedAt: 1 }), note('deleted', { trashedAt: 1 }), note('body', { title: 'Different', body: 'Find me' })]
  const tasks = [task('id 1', { title: 'Find me' }), task('done', { title: 'Find me', completed: true })]
  const results = searchTitles(' FiND ME ', tasks, notes, false)
  assert.deepEqual(results.notes, [{ title: 'Find me', href: '/home/?panel=notes&note=a%2Fb' }])
  assert.deepEqual(results.tasks, [{ title: 'Find me', href: '/tasks/?task=id%201' }])
  assert.deepEqual(searchTitles('', tasks, notes, false).notes, [])
  assert.equal(searchTitles('বাজেট', [], [], true).pages[0].href, '/money/?tab=budget')
  assert.equal(searchTitles('find me', [], Array.from({ length: 500 }, (_, i) => note(String(i))), false).notes.length, 6)
})

test('the empty Today dashboard in both languages leads to actual editors, not sample scores', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Dashboard = require('@/features/home/components/DashboardView').default
  for (const bn of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(Dashboard, { bn, path: '/home/' }))
    assert.match(html, /id="rhythm-next"/)
    assert.doesNotMatch(html, /preview=glass/)
    const links = Array.from(html.matchAll(/href="([^"]+)"/g), ([, href]) => new URL(href.replaceAll('&amp;', '&'), 'https://app.test'))
    const opens = (path, param, value) => links.some(url => url.pathname.replace(/\/$/, '') === path && url.searchParams.get(param) === value)
    assert.ok(opens('/tasks', 'action', 'add') && opens('/money', 'action', 'expense') && opens('/money', 'tab', 'budget'))
    assert.ok(links.some(url => url.searchParams.get('panel') === 'notes' && url.searchParams.get('action') === 'add'))
    assert.ok(html.includes(bn ? 'এখন করার মতো কোনো কাজ নেই।' : 'No tasks ready to work on today.'))
    assert.ok(html.includes(bn ? 'আজ কোনো খরচ লেখা হয়নি।' : 'No expenses recorded today.'))
    assert.ok(html.includes(bn ? 'আজ কোনো মেইল ফলো-আপ বাকি নেই' : 'No mail follow-ups due'))
    assert.ok(links.some(url => url.pathname.replace(/\/$/, '') === '/mail' && !url.search))
    assert.doesNotMatch(html, /id="today-mail-(reply|waiting)"/)
    assert.doesNotMatch(html, /wellness score|refresh AI|on track|9:00\s?AM/i)
  }
})

test('the server-rendered startup shell never renders a private child, navigation or tools', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const previous = require.extensions['.css']
  // Node has no Capacitor bridge; render the real lock/shell without loading the native ESM plugin.
  const native = require.resolve('@capgo/capacitor-native-biometric')
  const previousNative = require.cache[native]
  require.cache[native] = { loaded: true, exports: { NativeBiometric: {} } }
  require.extensions['.css'] = () => {}
  try {
    const TabsShell = require('@/components/shared/TabsShell').default
    const NeverMount = () => { throw new Error('Private child rendered during startup') }
    const html = renderToStaticMarkup(React.createElement(TabsShell, {}, React.createElement(NeverMount)))
    assert.match(html, /SelfSync/)
    assert.match(html, /aria-busy="true"/)
    assert.doesNotMatch(html, /<nav|<button|<input|href=|<time|Calculator|Notification/i)
  } finally {
    if (previous) require.extensions['.css'] = previous; else delete require.extensions['.css']
    if (previousNative) require.cache[native] = previousNative; else delete require.cache[native]
  }
})
