const test = require('node:test')
const assert = require('node:assert/strict')
const { resolveQuickTask } = require('@/app/(tabs)/tasks/components/QuickAdd/quickTaskDraft')

test('Quick Add builds the same task for review and saving; explicitly set fields win', () => {
  const { fields, canSave } = resolveQuickTask({
    text: 'Check high water tomorrow 15m !high @work #old',
    priority: 'low', category: 'study', dueDate: '', minutes: '৪০', tags: 'new, new, record',
  }, '2026-12-03')
  assert.equal(canSave, true)
  assert.equal(fields.title, 'Check high water')
  assert.equal(fields.priority, 'low')
  assert.equal(fields.category, 'study')
  assert.equal(fields.dueDate, undefined)
  assert.equal(fields.timeEstimate, 40)
  assert.deepEqual(fields.tags, ['new', 'record'])
})

test('Quick Add understands trailing dates, Bengali time, and keeps literal titles intact when requested', () => {
  const day = '2026-12-31'
  const text = 'নোট দেখুন আগামীকাল ২৫m #পরিকল্পনা'
  const { fields, canSave } = resolveQuickTask({ text }, day)
  assert.equal(canSave, true)
  assert.equal(fields.title, 'নোট দেখুন')
  assert.equal(fields.dueDate, '2027-01-01')
  assert.equal(fields.timeEstimate, 25)
  assert.deepEqual(fields.tags, ['পরিকল্পনা'])
  const literal = resolveQuickTask({ text, literal: true }, day).fields
  assert.equal(literal.title, text)
  assert.equal(literal.dueDate, undefined)
  assert.equal(literal.timeEstimate, undefined)
  assert.equal(resolveQuickTask({ text: 'Buy groceries today' }, day).fields.status, 'today')
  for (const minutes of ['0', '1441', '-3', '2.5', 'abc']) assert.equal(resolveQuickTask({ text: 'Task', minutes }, day).canSave, false)
  assert.equal(resolveQuickTask({ text: '#plan' }, day).canSave, false)
})
