const { test } = require('node:test')
const assert = require('node:assert/strict')
const { draftPatch, editDraft, editorValues, sameTaskStatus } = require('@/app/(tabs)/tasks/components/TaskDetailsModal/taskDetailsDraft.ts')
const { changeTask, rollRecurring } = require('@/app/(tabs)/tasks/utils/taskTransitions.ts')

const task = (extra = {}) => ({
  id: 'task', title: 'Read a chapter', category: 'study', priority: 'medium', status: 'today', recurring: 'none',
  completed: false, completedDates: [], sessions: [], reminders: [], dependencies: [], position: 0,
  createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-01T12:00:00Z', ...extra,
})

test('reverted and normalized editor edits produce no write', () => {
  const original = task({ tags: ['books', 'reading'], timeEstimate: 25 })
  let draft = editDraft({}, original, 'title', 'A different title')
  assert.equal(editorValues(original, draft).title, 'A different title')
  draft = editDraft(draft, original, 'title', original.title)
  assert.deepEqual(draft, {})

  draft = editDraft(draft, original, 'title', ` ${original.title} `)
  draft = editDraft(draft, original, 'description', '    ')
  draft = editDraft(draft, original, 'tags', 'books, reading, ')
  draft = editDraft(draft, original, 'timeEstimate', '025')
  const updated = { ...original, subtasks: [{ id: 'live', title: 'Live change', completed: false }] }
  assert.deepEqual(draftPatch(draft, updated, true), { updates: {} })
})

test('saving notes across a recurring rollover does not clear live changes or create a new completion', () => {
  const original = task({ completed: true, status: 'completed', recurring: 'daily', dueDate: '2026-12-02', completedDates: ['2026-12-02'] })
  const draft = editDraft({}, original, 'notes', 'Notes from before midnight')
  const subtasks = [{ id: 's', title: 'Saved immediately', completed: true }]
  const reminders = [{ id: 'r', remindAt: '2026-12-03T18:30:00Z', triggered: false }]
  const latest = { ...rollRecurring(original, '2026-12-03'), subtasks, reminders }
  assert.equal(editorValues(latest, draft).status, 'today')
  assert.equal(editorValues(latest, draft).dueDate, '2026-12-03')

  const { updates } = draftPatch(draft, latest, true)
  assert.deepEqual(updates, { notes: 'Notes from before midnight' })
  const saved = changeTask(latest, updates, new Date('2026-12-03T12:00:00Z'))
  assert.equal(saved.completed, false)
  assert.equal(saved.status, 'today')
  assert.equal(saved.dueDate, '2026-12-03')
  assert.deepEqual(saved.completedDates, ['2026-12-02'])
  assert.equal(saved.subtasks, subtasks)
  assert.equal(saved.reminders, reminders)
})

test('dirty status and due date cannot overwrite an intervening schedule change', () => {
  const original = task({ completed: true, status: 'completed', recurring: 'daily', dueDate: '2026-12-02', completedDates: ['2026-12-02'] })
  const latest = rollRecurring(original, '2026-12-03')
  let draft = editDraft({}, original, 'status', 'upcoming')
  draft = editDraft(draft, original, 'notes', 'Keep this draft')
  assert.equal(editorValues(latest, draft).status, 'upcoming')
  assert.equal(sameTaskStatus(original, latest), false)
  assert.deepEqual(draftPatch(draft, latest, true), { issue: 'conflict', field: 'status' })
  const afterReset = editDraft(draft, latest, 'status', latest.status)
  assert.deepEqual(draftPatch(afterReset, latest, true), { updates: { notes: 'Keep this draft' } })

  const dates = editDraft({}, original, 'dueDate', '2026-12-04')
  assert.deepEqual(draftPatch(dates, latest, true), { issue: 'conflict', field: 'dueDate' })
  assert.deepEqual(draftPatch(dates, { ...latest, dueDate: '2026-12-04' }, true), { updates: {} })
})

test('a blocked completion or same-field edit returns an issue instead of writing other draft fields', () => {
  const original = task()
  const complete = editDraft(editDraft({}, original, 'notes', 'Draft'), original, 'status', 'completed')
  assert.deepEqual(draftPatch(complete, original, false), { issue: 'blocked', field: 'status' })
  assert.deepEqual(draftPatch(complete, original, true), { updates: { notes: 'Draft', status: 'completed' } })
  assert.deepEqual(draftPatch(complete, { ...original, completed: true, status: 'completed' }, false), { updates: { notes: 'Draft' } })

  const rename = editDraft({}, original, 'title', 'Local draft')
  assert.deepEqual(draftPatch(rename, { ...original, title: 'Intervening title' }, true), { issue: 'conflict', field: 'title' })
})

test('an invalid edited title, estimate, or date is not submitted; optional fields can be cleared', () => {
  const original = task({ timeEstimate: 25, dueDate: '2026-12-02' })
  for (const [key, values] of [
    ['title', ['   ']],
    ['timeEstimate', ['0', '-1', '2.5', '1e2', '2 min', '9007199254740992']],
    ['dueDate', ['-', '2026-02-30', '2026-12-03T12:00:00Z']],
  ]) {
    for (const value of values) {
      assert.deepEqual(draftPatch(editDraft({}, original, key, value), original, true), { issue: 'invalid', field: key })
    }
  }
  const cleared = editDraft(editDraft({}, original, 'dueDate', ''), original, 'timeEstimate', '')
  assert.deepEqual(draftPatch(cleared, original, true), { updates: { dueDate: undefined, timeEstimate: undefined } })
  assert.deepEqual(draftPatch(editDraft({}, original, 'timeEstimate', '\u09e9\u09e6'), original, true), { updates: { timeEstimate: 30 } })
})

test('mail lane merges the latest metadata and unlink only removes the original conversation', () => {
  const source = { accountId: 'account', messageId: 'message', threadId: 'thread' }
  const original = task({ mailFollowUp: { lane: 'reply', source } })
  const latest = { ...original, mailFollowUp: { lane: 'reply', source: { ...source, reviewedReply: { id: 'ack', date: 100 } }, reminderId: 'new-reminder' } }
  const lane = editDraft({}, original, 'mailLane', 'waiting')
  assert.deepEqual(draftPatch(lane, latest, true), { updates: { mailFollowUp: { ...latest.mailFollowUp, lane: 'waiting' } } })
  assert.deepEqual(draftPatch(lane, { ...latest, mailFollowUp: undefined }, true), { issue: 'conflict', field: 'mailLane' })

  const unlink = editDraft({}, original, 'unlinkMail', true)
  assert.deepEqual(draftPatch(unlink, latest, true), { updates: { mailFollowUp: { ...latest.mailFollowUp, source: undefined } } })
  assert.deepEqual(draftPatch(unlink, { ...latest, mailFollowUp: { lane: 'reply' } }, true), { updates: {} })
  const replacement = { ...latest, mailFollowUp: { ...latest.mailFollowUp, source: { ...source, threadId: 'other' } } }
  assert.deepEqual(draftPatch(unlink, replacement, true), { issue: 'conflict', field: 'unlinkMail' })
})
