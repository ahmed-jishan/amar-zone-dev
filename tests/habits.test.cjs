const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
require('./register.cjs')
const { useTaskStore: store } = require('@/lib/store/taskStore')
const { todayISO, offsetDay } = require('@/lib/utils/helpers')
const { addHabit, setHabitGoal, toggleHabitToday, habitProgress, isHabit } = require('@/features/habits/habits')
const key = 'selfsync-tasks'
const all = () => store.getState().tasks
const reading = '১০ মিনিট পড়া'
const seed = (tasks) => store.setState({ tasks })

beforeEach(async () => { localStorage.clear(); await store.persist.rehydrate() })

test('Creating a habit adds only an explicit daily task; ordinary same-name or tagged recurring tasks remain untouched', () => {
  store.getState().addTask({ title: reading, category: 'study', status: 'inbox', priority: 'low', completed: false, recurring: 'daily', tags: ['habit'] })
  const unrelated = all()[0]
  assert.equal(addHabit(` ${reading} `, 3), 'saved')
  assert.deepEqual(all().filter(isHabit).map(t => [t.title, t.recurring, t.habitGoalPerWeek]), [[reading, 'daily', 3]])
  const habit = all()[1]
  assert.equal(toggleHabitToday(habit.id, todayISO()), 'saved')
  assert.equal(store.getState().tasks[1].completed, true)
  assert.deepEqual(JSON.parse(localStorage.getItem(key)).state.tasks[1].completedDates, [todayISO()])
  // Using the Tasks screen action immediately reverses the same mark in Habits.
  store.getState().toggleComplete(habit.id)
  assert.equal(habitProgress(all()[1], todayISO()).checked, false)
  assert.equal(setHabitGoal(habit.id, 5), 'saved')
  assert.equal(all()[1].habitGoalPerWeek, 5)
  assert.equal(all()[0], unrelated)
  assert.equal(localStorage.length, 1)
})

test('Two local days meet a weekly target; a missed day breaks the streak; two taps reverse only today', async t => {
  const zone = process.env.TZ
  process.env.TZ = 'Asia/Dhaka'
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-22T18:05:00Z') })
  assert.equal(todayISO(), '2026-11-23') // Already Monday in Dhaka, still Sunday in UTC.
  assert.equal(addHabit(reading, 2), 'saved')
  const id = all()[0].id
  const toggle = () => toggleHabitToday(id, todayISO())
  const progress = () => habitProgress(all()[0], todayISO())
  assert.equal(toggle(), 'saved')
  t.mock.timers.setTime(Date.parse('2026-11-23T18:05:00Z'))
  assert.equal(progress().streak, 1); assert.equal(progress().checked, false)
  assert.equal(toggle(), 'saved'); assert.equal(progress().count, 2); assert.equal(progress().streak, 2)
  await store.persist.rehydrate()
  assert.deepEqual(all()[0].completedDates, ['2026-11-23', '2026-11-24'])
  t.mock.timers.setTime(Date.parse('2026-11-25T18:05:00Z'))
  store.getState().refreshRecurring(todayISO()) // Standard midnight/resume path in the unlocked shell.
  assert.equal(progress().streak, 0); assert.equal(progress().count, 2)
  assert.equal(toggle(), 'saved'); assert.equal(progress().streak, 1); assert.equal(progress().count, 3)
  assert.equal(toggle(), 'saved'); assert.equal(progress().count, 2); assert.equal(progress().checked, false)
  assert.deepEqual(all()[0].completedDates, ['2026-11-23', '2026-11-24'])
})

test('Week and streak use valid unique local check-ins, not flags, future dates, edits or UTC 24-hour intervals', t => {
  const zone = process.env.TZ
  process.env.TZ = 'America/New_York'
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
  const task = { completed: true, completedAt: '2026-03-10', updatedAt: '2026-03-10', completedDates: [
    '2026-03-07', '2026-03-08', '2026-03-09T01:00:00Z', '2026-03-09', '2026-03-09', '2026-03-12', '2026-02-31', '1', 'invalid', null] }
  const progress = habitProgress(task, '2026-03-10') // New York DST started Sunday; 01:00Z Monday was still Sunday.
  assert.equal(progress.week[0].date, '2026-03-09'); assert.equal(progress.week[6].date, '2026-03-15')
  assert.equal(progress.count, 1); assert.equal(progress.streak, 3); assert.equal(progress.checked, false)
  assert.equal(progress.week[3].checked, false)
  assert.equal(habitProgress({ ...task, completedDates: [] }, '2026-03-10').streak, 0)
  assert.equal(habitProgress(task, '2026-03-16').count, 0)
})

test('Archive, non-marked tasks, duplicate IDs or titles, stale day taps and dependency blocks never write', () => {
  assert.equal(addHabit(reading, 7), 'saved')
  const habit = all()[0], today = todayISO()
  assert.equal(addHabit(reading, 3), 'duplicate')
  for (const goal of [0, 8, 1.1, NaN, '3']) assert.equal(setHabitGoal(habit.id, goal), 'invalid')
  assert.equal(addHabit('  ', 1), 'invalid')
  for (const changed of [{ status: 'archived' }, { archivedAt: '2026-01-01' }, { recurring: 'weekly' }, { habitGoalPerWeek: undefined, tags: ['habit'] }]) {
    seed([{ ...habit, ...changed }]); const raw = localStorage.getItem(key)
    assert.equal(toggleHabitToday(habit.id, today), 'changed'); assert.equal(setHabitGoal(habit.id, 2), 'changed')
    assert.equal(localStorage.getItem(key), raw)
  }
  seed([habit, { ...habit, title: 'Duplicate ID' }]); const duplicates = localStorage.getItem(key)
  assert.equal(toggleHabitToday(habit.id, today), 'changed'); assert.equal(localStorage.getItem(key), duplicates)
  seed([{ ...habit, dependencies: [{ taskId: 'prereq', type: 'requires' }] }, { ...habit, id: 'prereq', habitGoalPerWeek: undefined }])
  const before = localStorage.getItem(key)
  assert.equal(toggleHabitToday(habit.id, offsetDay(today, -1)), 'changed'); assert.equal(toggleHabitToday(habit.id, today), 'blocked')
  assert.equal(localStorage.getItem(key), before)
})

test('Checking a stale habit does not roll another due task or invent days from a stale completedAt field', () => {
  addHabit(reading, 4)
  const base = all()[0], today = todayISO(), old = offsetDay(today, -3)
  const stale = { ...base, status: 'completed', completed: true, dueDate: old, completedDates: [old], completedAt: `${old}T12:00:00` }
  const ordinary = { ...stale, id: 'ordinary', habitGoalPerWeek: undefined }
  seed([stale, ordinary]); assert.equal(toggleHabitToday(stale.id, today), 'saved')
  assert.equal(all()[1], ordinary); assert.deepEqual(all()[0].completedDates, [old, today])
  seed([{ ...base, completedAt: `${old}T12:00:00`, completedDates: [] }])
  assert.equal(toggleHabitToday(base.id, today), 'changed'); assert.deepEqual(all()[0].completedDates, [])
  seed([{ ...base, completedDates: [today, today, old], completed: false }])
  assert.equal(toggleHabitToday(base.id, today), 'saved'); assert.deepEqual(all()[0].completedDates, [old])
})

test('A quota failure preserves original task bytes, absent keys, Undo and in-memory state on a rollover check-in', t => {
  const previous = store.getState()
  const quota = t.mock.method(localStorage, 'setItem', () => { throw new Error('quota') })
  assert.equal(addHabit(reading, 3), 'storage'); assert.equal(localStorage.getItem(key), null); assert.equal(store.getState(), previous)
  quota.mock.restore()
  addHabit(reading, 3)
  const old = offsetDay(todayISO(), -1)
  seed([{ ...all()[0], dueDate: old, completed: true, status: 'completed', completedDates: [old] }])
  const before = store.getState(), bytes = localStorage.getItem(key)
  const full = t.mock.method(localStorage, 'setItem', () => { throw new Error('quota') })
  assert.equal(toggleHabitToday(before.tasks[0].id, todayISO()), 'storage')
  assert.equal(localStorage.getItem(key), bytes); assert.equal(store.getState(), before)
  full.mock.restore()
  const writes = t.mock.method(localStorage, 'setItem')
  assert.equal(toggleHabitToday(before.tasks[0].id, todayISO()), 'saved')
  assert.equal(writes.mock.callCount(), 1, 'rollover and check-in are one canonical task write')
})

test('A corrupted or externally replaced task store cannot be overwritten by a habit action', () => {
  addHabit(reading, 3); const before = store.getState(), raw = JSON.parse(localStorage.getItem(key))
  for (const [bytes, result] of [['{', 'storage'], ['null', 'storage'], [JSON.stringify({ ...raw, version: 999 }), 'storage'],
    [JSON.stringify({ ...raw, state: { ...raw.state, tasks: [{ ...all()[0], title: 'Imported change' }] } }), 'changed']]) {
    localStorage.setItem(key, bytes)
    assert.equal(toggleHabitToday(all()[0].id, todayISO()), result)
    assert.equal(localStorage.getItem(key), bytes); assert.equal(store.getState(), before)
  }
})

test('Habit goal and check-in survive the normal Tasks-only portable backup and restore', async () => {
  const { collectBackupPayload, restoreBackup } = require('@/lib/backup')
  addHabit(reading, 4); const id = all()[0].id
  toggleHabitToday(id, todayISO())
  const payload = JSON.parse(JSON.stringify(collectBackupPayload({ tasks: true })))
  assert.deepEqual(Object.keys(payload), ['tasks']); assert.equal(payload.tasks.tasks[0].habitGoalPerWeek, 4)
  seed([])
  assert.equal((await restoreBackup(payload, { strategy: 'replace' })).success, true)
  await store.persist.rehydrate()
  assert.equal(all().length, 1); assert.equal(all()[0].id, id); assert.equal(all()[0].habitGoalPerWeek, 4)
  assert.deepEqual(all()[0].completedDates, [todayISO()]); assert.equal(habitProgress(all()[0], todayISO()).count, 1)
})

test('Both language views show the recorded week, localized goal and reversible today button; archives stay hidden', t => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Page = require('@/app/(tabs)/habits/page').default
  assert.equal(addHabit(reading, 3), 'saved'); assert.equal(toggleHabitToday(all()[0].id, todayISO()), 'saved')
  seed([...all(), { ...all()[0], status: 'archived', id: 'archive', title: 'Hidden archived title' }])
  let language = 'en'
  // Supply the live store snapshot to the server renderer, which otherwise selects Zustand's empty pre-hydration snapshot.
  t.mock.method(require('@/lib/store/taskStore'), 'useTaskStore', selector => selector(store.getState()))
  t.mock.method(require('@/features/settings/store/settingsStore'), 'useSettingsStore', selector => selector({ language }))
  const en = renderToStaticMarkup(React.createElement(Page))
  assert.match(en, /Monday to Sunday/); assert.match(en, /1 \/ 3/); assert.match(en, /Undo today’s check-in/)
  assert.doesNotMatch(en, /Hidden archived title/)
  language = 'bn'
  const bn = renderToStaticMarkup(React.createElement(Page))
  assert.match(bn, /সোমবার থেকে রবিবার/); assert.match(bn, /১ \/ ৩/); assert.match(bn, /আজকের চিহ্ন সরান/)
  assert.match(bn, /aria-pressed="true"/); assert.doesNotMatch(bn, /Hidden archived title/)
})
