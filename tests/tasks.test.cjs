const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { localDayKey, offsetDay, todayISO, calendarDayDifference } = require('@/lib/utils/helpers.ts')
const { getRelativeDate, formatTaskDate, isDateOverdue } = require('@/app/(tabs)/tasks/utils/taskDates.ts')
const { groupTasks, taskStats } = require('@/app/(tabs)/tasks/utils/taskGrouping.ts')
const { filterTasks } = require('@/app/(tabs)/tasks/utils/taskFilters.ts')
const { completionDays, taskActivity, activityStreak, periodActivity } = require('@/app/(tabs)/tasks/utils/taskActivity.ts')
const { elapsedMs, openSession, POMODORO_MS } = require('@/app/(tabs)/tasks/utils/taskSessions.ts')
const { taskLinkIntent } = require('@/app/(tabs)/tasks/utils/taskLinks.ts')
const { allowed, taskNotices, reconcileDeviceQueue } = require('@/app/(tabs)/tasks/utils/deviceReminders.ts')
const { useTaskStore } = require('@/lib/store/taskStore.ts')
const { useLogsStore } = require('@/features/namaz/store/logsStore.ts')
const { reportSummary } = require('@/features/analytics/summary.ts')

const store = useTaskStore.getState
const getTask = (id) => store().tasks.find((t) => t.id === id)
const task = (id, more = {}) => ({ id, title: id, status: 'inbox', priority: 'medium', category: 'work', recurring: 'none',
  position: 0, completed: false, completedDates: [], sessions: [], reminders: [], dependencies: [],
  createdAt: '2025-01-01T08:00:00Z', updatedAt: '2025-01-01T08:00:00Z', ...more })

beforeEach(async () => {
  localStorage.clear()
  await useTaskStore.persist.rehydrate()
  useTaskStore.setState({ tasks: [], focusedTask: null, undoStack: [], canUndo: false, selectedIds: [], isSelectionMode: false })
})

function clock(t, at, zone) {
  const RealDate = Date, oldTZ = process.env.TZ
  if (zone) process.env.TZ = zone
  let now = RealDate.parse(at)
  global.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  t.after(() => { global.Date = RealDate; if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ })
  return (ms) => { now += ms }
}

test('Dhaka just after midnight: instants use local date while date-only values do not shift', (t) => {
  clock(t, '2025-01-01T18:05:00Z', 'Asia/Dhaka')
  assert.equal(todayISO(), '2025-01-02')
  assert.equal(localDayKey('2025-01-01T18:01:00Z'), '2025-01-02')
  assert.equal(localDayKey('2025-01-01'), '2025-01-01')
  assert.deepEqual(getRelativeDate('2025-01-02'), { label: 'Today', isOverdue: false })
  assert.equal(formatTaskDate('2025-01-03'), 'Tomorrow')
  assert.equal(isDateOverdue('2025-01-01'), true)
  assert.equal(isDateOverdue('invalid'), false)
  assert.equal(localDayKey('2025-02-30'), '')
  useTaskStore.setState({ tasks: [task('new', { createdAt: '2025-01-01T18:01:00Z' }), task('old'), task('archived', { status: 'archived', dueDate: todayISO() })] })
  assert.deepEqual(store().getTodaysTasks().map((t) => t.id), ['new'])
  assert.equal(taskActivity(store().tasks).created['2025-01-02'], 1)
})

test('Los Angeles at 23:59 and both DST changes count calendar boundaries, not 24-hour periods', (t) => {
  clock(t, '2025-03-09T07:59:59Z', 'America/Los_Angeles')
  assert.equal(todayISO(), '2025-03-08')
  assert.equal(formatTaskDate('2025-03-09'), 'Tomorrow')
  assert.equal(getRelativeDate('2025-03-08').isOverdue, false)
  for (const [before, after] of [['2025-03-09', '2025-03-10'], ['2025-11-02', '2025-11-03']]) {
    assert.equal(calendarDayDifference(after, before), 1)
    assert.equal(offsetDay(before, 1), after)
    assert.equal(formatTaskDate(after, before), 'Tomorrow')
  }
  assert.equal(localDayKey('2025-03-10T01:00:00Z'), '2025-03-09')
})

test('editor status, checkboxes, bulk operations, archive and undo share completion history', (t) => {
  clock(t, '2025-02-03T21:00:05Z', 'Asia/Dhaka')
  const day = todayISO()
  useTaskStore.setState({ tasks: [task('a', { status: 'in-progress', completedDates: ['2025-02-03'] }), task('b'), task('c')] })
  store().updateTask('a', { status: 'completed' })
  assert.equal(getTask('a').completed, true)
  assert.equal(getTask('a').completedAt, new Date().toISOString())
  store().updateTask('a', { title: 'edited', status: 'completed' })
  assert.deepEqual(getTask('a').completedDates, ['2025-02-03', day])
  store().toggleTask('a')
  assert.equal(getTask('a').status, 'in-progress')
  assert.equal(getTask('a').completedAt, undefined)
  assert.deepEqual(getTask('a').completedDates, ['2025-02-03'])
  store().selectAll(['c', 'a'])
  store().bulkSetStatus('completed')
  assert.deepEqual(store().tasks.map((t) => t.completed), [true, false, true])
  store().undo()
  assert.deepEqual(store().tasks.map((t) => t.status), ['in-progress', 'inbox', 'inbox'])
  assert.deepEqual(getTask('a').completedDates, ['2025-02-03'])
  assert.deepEqual(getTask('c').completedDates, [])
  store().selectAll(['b', 'a']); store().bulkComplete(true)
  const stats = taskStats(store().tasks, day)
  assert.deepEqual([stats.total, stats.completed, stats.pending, stats.completionRate], [3, 2, 1, 67])
  store().archiveTask('b')
  assert.equal(taskStats(store().tasks, day).total, 2)
  assert.equal(periodActivity(store().tasks, day, day).completions, 2, 'archived work stays in history')
  store().unarchiveTask('b')
  assert.equal(getTask('b').status, 'completed')
  store().toggleComplete('b'); assert.deepEqual(getTask('b').completedDates, [])
})

test('reload repairs conflicting v0 status/checkbox without inventing history or dropping metadata', async (t) => {
  clock(t, '2025-02-04T05:00:00Z', 'UTC')
  const saved = [task('status', { status: 'completed', description: 'keep', extraField: { opaque: 7 }, reminders: [{ id: 'r', remindAt: '2025-03-10T10:00:00Z', triggered: false }], completedDates: undefined }),
    task('check', { completed: true, completedDates: ['2025-02-01', '2025-02-01'] }), task('arch', { status: 'archived', completed: true })]
  localStorage.setItem('selfsync-tasks', JSON.stringify({ version: 0, state: { tasks: saved, sortMode: 'priority', viewMode: 'timeline' } }))
  await useTaskStore.persist.rehydrate()
  assert.equal(getTask('status').completed, true)
  assert.deepEqual(completionDays(getTask('status')), [])
  assert.deepEqual(getTask('status').extraField, { opaque: 7 })
  assert.deepEqual(getTask('status').reminders, saved[0].reminders)
  assert.equal(getTask('check').status, 'completed')
  assert.equal(getTask('arch').status, 'archived')
  assert.deepEqual(completionDays(getTask('check')), ['2025-02-01'])
  assert.equal(store().sortMode, 'priority'); assert.equal(store().viewMode, 'timeline')
  assert.equal(periodActivity(store().tasks, '2025-02-04', '2025-02-04').completions, 0)
})

test('each open or completed task appears in one list section and archived work never leaks into All', () => {
  const day = '2025-01-03'
  const tasks = [task('due', { dueDate: day }), task('over', { status: 'today', dueDate: '2025-01-02' }), task('progress', { status: 'in-progress', dueDate: day }), task('next', { dueDate: '2025-01-06' }), task('done', { completed: true }), task('arch', { status: 'archived', dueDate: '2025-01-01' })]
  const grouped = Object.values(groupTasks(tasks, day)).flat().map((t) => t.id)
  assert.equal(grouped.length, 5); assert.equal(new Set(grouped).size, 5)
  assert.deepEqual(filterTasks(tasks, 'in-progress', day).map((t) => t.id), ['progress'])
  assert.deepEqual(filterTasks(tasks, 'overdue', day).map((t) => t.id), ['over'])
  assert.equal(filterTasks(tasks, 'today', day).length, taskStats(tasks, day).today)
  assert.deepEqual(filterTasks(tasks, 'archived', day).map((t) => t.id), ['arch'])
  assert.equal(filterTasks(tasks, 'all', day).length, 5)
})

test('recurring completion rolls over on the next local day without removing earlier activity', (t) => {
  const advance = clock(t, '2025-03-10T06:59:00Z', 'America/Los_Angeles')
  useTaskStore.setState({ tasks: [task('read', { recurring: 'daily', dueDate: '2025-03-09' })] })
  store().toggleTask('read'); advance(61_000); store().refreshRecurring()
  assert.equal(getTask('read').status, 'today'); assert.equal(getTask('read').completed, false)
  assert.deepEqual(completionDays(getTask('read')), ['2025-03-09'])
  store().toggleTask('read')
  const activity = taskActivity(store().tasks)
  assert.equal(activityStreak(activity.completed, '2025-03-10'), 2)
  assert.equal(activityStreak(activity.completed, '2025-03-11'), 2)
  assert.equal(activityStreak(activity.completed, '2025-03-12'), 0)
  assert.equal(periodActivity(store().tasks, '2025-03-09', '2025-03-10').completions, 2)
})

test('focus timing survives reload, skips paused time, switches cleanly and never ends twice', async (t) => {
  const advance = clock(t, '2025-02-04T10:00:00Z', 'UTC')
  useTaskStore.setState({ tasks: [task('a', { actualTime: 5 }), task('b'), task('done', { completed: true, status: 'completed' })] })
  const id = store().startSession('a', 'focus')
  advance(30_750)
  assert.equal(store().startSession('a', 'focus'), id)
  assert.equal(elapsedMs(openSession(getTask('a'))), 30_750)
  store().pauseSession('a', id); advance(2 * 60 * 60 * 1000)
  await useTaskStore.persist.rehydrate()
  assert.equal(store().focusedTask.id, 'a'); assert.equal(elapsedMs(openSession(getTask('a'))), 30_750)
  assert.equal(store().startSession('a', 'focus'), id); advance(29_250)
  await useTaskStore.persist.rehydrate()
  assert.equal(elapsedMs(openSession(getTask('a'))), 60_000)
  const next = store().startSession('b', 'deep_work')
  assert.equal(getTask('a').sessions[0].durationSeconds, 60); assert.equal(getTask('a').actualTime, 6)
  assert.equal(store().startSession('done', 'focus'), ''); assert.equal(store().startSession('missing', 'focus'), '')
  assert.equal(store().focusedTask.id, 'b'); advance(9150)
  store().endSession('b', next); advance(120_000); store().endSession('b', next)
  assert.equal(getTask('b').sessions[0].durationSeconds, 9); assert.equal(store().focusedTask, null)
})

test('a delayed pomodoro ends at its deadline and completing or archiving a task closes its timer', (t) => {
  const advance = clock(t, '2025-02-04T10:00:00Z', 'UTC')
  useTaskStore.setState({ tasks: [task('a')] })
  const id = store().startSession('a', 'pomodoro'); advance(3 * POMODORO_MS)
  store().endSession('a', id)
  assert.equal(getTask('a').actualTime, 25); assert.equal(getTask('a').sessions[0].endedAt, '2025-02-04T10:25:00.000Z')
  store().startSession('a', 'focus'); advance(61_000); store().updateTask('a', { status: 'completed' })
  assert.equal(store().focusedTask, null); assert.equal(getTask('a').actualTime, 26)
  store().undo(); assert.equal(store().focusedTask, null)
  store().startSession('a', 'focus'); store().archiveTask('a'); assert.equal(store().focusedTask, null)
})

test('Today links resolve against actual IDs and refuse unavailable focus targets', () => {
  const tasks = [task('id /?&'), task('a', { status: 'archived' }), task('c', { completed: true })]
  const intent = (p) => taskLinkIntent(new URLSearchParams(p), tasks)
  assert.equal(intent('action=add').type, 'add')
  assert.equal(intent(`focus=${encodeURIComponent(tasks[0].id)}`).task, tasks[0])
  assert.equal(intent(`task=${encodeURIComponent(tasks[0].id)}`).type, 'details')
  for (const id of ['a', 'c', 'missing', '']) assert.equal(intent(`focus=${id}`).type, 'notice')
  assert.equal(intent('x=other'), null)
})

test('500 task matches retain their count; an expanded section mounts 40 rows, a collapsed section mounts none', () => {
  const { createElement } = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Section = require('@/app/(tabs)/tasks/components/TaskList/TaskSection.tsx').default
  const tasks = Array.from({ length: 500 }, (_, i) => task(`row-${i}`))
  const render = (defaultCollapsed) => renderToStaticMarkup(createElement(Section, { title: 'Inbox', tasks, defaultCollapsed }))
  const expanded = render(false)
  assert.equal((expanded.match(/type="checkbox"/g) || []).length, 40)
  assert.match(expanded, /Show more inbox tasks \(460 remaining\)/)
  assert.match(expanded, /row-39</); assert.doesNotMatch(expanded, /row-40</)
  assert.equal((render(true).match(/type="checkbox"/g) || []).length, 0)
  assert.equal(taskStats(tasks).total, 500)
})

test('7-day and month-to-date reports use real prayer slots, historical completion-days and wallet-currency cash flow', (t) => {
  clock(t, '2025-03-03T04:00:00Z', 'Asia/Dhaka')
  const day = todayISO()
  useLogsStore.setState({ logs: {} })
  const mark = useLogsStore.getState().updatePrayer
  mark(day, 'Fajr', 'onTime'); mark(day, 'Asr', 'late'); mark(day, 'Isha', 'missed'); mark('2025-02-25', 'Dhuhr', 'jamaat'); mark('2025-03-04', 'Isha', 'onTime')
  assert.ok(localStorage.getItem('namaz-prayer-logs'))
  const tasks = [task('daily', { completedDates: ['2025-02-25', day, day] }), task('past', { completed: true, completedDates: ['2025-01-01'] }),
    task('legacy', { completed: true, completedAt: '2025-03-02T19:00:00Z' }), task('arch', { status: 'archived', completedDates: ['2025-03-01'] })]
  const txn = (type, amount, date, category, more = {}) => ({ type, amount, date, category, status: 'completed', walletId: 'cash', ...more })
  const txns = [txn('expense', 100, day, 'transfer'), txn('income', 100, day, 'transfer'), txn('expense', 10.24, day, 'food'),
    txn('expense', 25, '2025-02-25', 'food'), txn('income', 200, '2025-03-01', 'salary'), txn('expense', 4, day, 'food', { walletId: 'usd' }),
    txn('expense', 7, day, 'food', { status: 'pending' }), txn('expense', 100, '2025-03-04', 'food')]
  const report = (period, input = txns) => reportSummary(tasks, input, useLogsStore.getState().logs, day, period, [{ id: 'cash', currency: 'BDT' }, { id: 'usd', currency: 'USD' }], 'BDT')
  const week = report('week'), month = report('month')
  assert.deepEqual([week.start, week.completedToday, week.completions, week.prayers], ['2025-02-25', 2, 4, 3])
  assert.deepEqual([month.start, month.completedToday, month.completions, month.prayers], ['2025-03-01', 2, 3, 2])
  assert.deepEqual(week.money, { BDT: { expense: 35.24, income: 200 }, USD: { expense: 4, income: 0 } })
  assert.equal(month.money.BDT.expense, 10.24)
  assert.deepEqual(report('week', txns.slice(0, 2)).money, { BDT: { expense: 0, income: 0 } })
  const unknown = report('week', [txn('expense', 100, day, 'food', { walletId: 'deleted' })])
  assert.equal(unknown.unassigned, 1); assert.deepEqual(unknown.money, {})
  const singleCurrency = reportSummary([], [txn('expense', 10, day, 'food', { walletId: undefined })], {}, day, 'week', [{ id: 'cash', currency: 'BDT' }], 'BDT')
  assert.equal(singleCurrency.money.BDT.expense, 10, 'legacy single-currency rows follow the same rule as the Money report')
})

const policy = { enabled: true, tasks: true, money: true, quiet: false, start: '22:00', end: '07:00' }
function fakeQueue() {
  const queued = new Map(), receipts = [], scheduled = [], cancelled = [], fired = [], ids = new Map()
  const port = { idFor: (tag) => { if (!ids.has(tag)) ids.set(tag, ids.size + 1); return ids.get(tag) },
    pending: async () => [...queued.values()], delivered: async () => receipts,
    cancel: async (id) => { cancelled.push(id); queued.delete(id) }, fired: (n) => fired.push(n.tag),
    schedule: async (n, at) => { const id = port.idFor(n.tag); scheduled.push([n.tag, at.toISOString()]); queued.set(id, { id, title: n.title, body: n.body, extra: { tag: n.tag }, schedule: { at } }); return true } }
  return { port, queued, receipts, scheduled, cancelled, fired }
}

test('native queue schedules future reminders once, edits/cancels only owned entries, and never marks acceptance as delivery', (t) => {
  clock(t, '2025-04-01T08:00:00Z', 'UTC')
  return (async () => {
    const { port, queued, scheduled, cancelled, fired } = fakeQueue(), accepted = {}
    const row = task('t', { reminders: [{ id: 'r', message: 'first', remindAt: '2025-04-01T10:00:00Z', triggered: false }] })
    const run = (rows, p = policy) => reconcileDeviceQueue(taskNotices(rows), p, accepted, port, Date.now())
    for (const [id, tag] of [[81, 'prayer:2025-04-01:fajr:reminder'], [82, 'loan-another-surface'], [83, undefined]]) queued.set(id, { id, extra: { tag } })
    await run([row]); await run([row])
    assert.equal(scheduled.length, 1); assert.equal(scheduled[0][1], '2025-04-01T10:00:00.000Z'); assert.deepEqual(fired, [])
    const old = scheduled[0][0]
    row.reminders[0].remindAt = '2025-04-01T11:00:00Z'
    await run([row]); assert.deepEqual(cancelled, [port.idFor(old)])
    row.title = 'renamed'; row.reminders[0].message = 'edited'; await run([row])
    assert.equal(scheduled.length, 3); assert.equal(queued.get(port.idFor(scheduled[2][0])).title, 'renamed')
    await run([row], { ...policy, enabled: false }); assert.equal(queued.size, 3)
    await run([row]); await run([{ ...row, status: 'archived' }]); assert.equal(queued.size, 3)
    assert.deepEqual([...queued.keys()], [81, 82, 83]); assert.deepEqual(fired, [])
  })()
})

test('failed, quiet, absent, or stale alarms never claim fired; a matching due receipt marks just its original occurrence', async (t) => {
  const advance = clock(t, '2025-04-01T21:00:00Z', 'UTC')
  const { port, scheduled, receipts, queued, fired } = fakeQueue(), accepted = {}
  const row = task('t', { reminders: [{ id: 'r', remindAt: '2025-04-01T22:30:00Z', triggered: false }] })
  useTaskStore.setState({ tasks: [row] })
  const notices = taskNotices([row]), n = notices[0]
  assert.equal(allowed(n, { ...policy, quiet: true }, Date.now()), false)
  assert.equal(allowed(n, { ...policy, tasks: false }, Date.now()), false)
  await reconcileDeviceQueue(notices, { ...policy, quiet: true }, accepted, port); assert.equal(scheduled.length, 0)
  await reconcileDeviceQueue(notices, policy, accepted, { ...port, schedule: async () => false }); assert.deepEqual(accepted, {}); assert.deepEqual(fired, [])
  await reconcileDeviceQueue(notices, policy, accepted, port)
  store().markReminderTriggered('t', 'r', n.remindAt); assert.equal(getTask('t').reminders[0].triggered, false)
  advance(2 * 3600_000); queued.clear()
  await reconcileDeviceQueue(notices, policy, accepted, port); assert.equal(scheduled.length, 1); assert.deepEqual(fired, [])
  receipts.push({ id: port.idFor(n.tag), title: n.title, body: n.body })
  await reconcileDeviceQueue(notices, policy, accepted, port); assert.deepEqual(fired, [n.tag])
  const snoozed = new Date(Date.now() + 600_000).toISOString()
  store().updateTask('t', { reminders: [{ ...row.reminders[0], remindAt: snoozed }] })
  advance(601_000); store().markReminderTriggered('t', 'r', n.remindAt); assert.equal(getTask('t').reminders[0].triggered, false)
  store().markReminderTriggered('t', 'r', snoozed); assert.equal(getTask('t').reminders[0].triggered, true)
  assert.equal(taskNotices(store().tasks).length, 1, 'confirmed device delivery does not dismiss the in-app reminder')
})

test('an occupied device ID or misleading foreign category is never overwritten or cancelled', async (t) => {
  clock(t, '2025-04-01T08:00:00Z', 'UTC')
  const { port, queued, scheduled, cancelled } = fakeQueue()
  const notices = taskNotices([task('a', { reminders: [{ id: 'r', remindAt: '2025-04-01T09:00:00Z', triggered: false }] })])
  const id = port.idFor(notices[0].tag)
  queued.set(id, { id, extra: { tag: 'prayer:alarm', category: 'prayer' } })
  await reconcileDeviceQueue(notices, policy, {}, port)
  queued.set(id, { id, extra: { tag: notices[0].tag, category: 'prayer' } })
  queued.set(90, { id: 90, extra: { tag: 'task-other-surface' } })
  await reconcileDeviceQueue(notices, policy, {}, port)
  await reconcileDeviceQueue([], { ...policy, enabled: false }, {}, port)
  assert.deepEqual(scheduled, []); assert.deepEqual(cancelled, []); assert.equal(queued.size, 2)
})
