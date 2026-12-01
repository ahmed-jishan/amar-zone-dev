const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

// Match the export's trailingSlash setting in this isolated test process.
process.env.__NEXT_TRAILING_SLASH = 'true'
const css = require.resolve('@/features/mail/replies/replies.css')
require.cache[css] = { loaded: true, exports: {} }
const ReplyPanel = require('@/features/mail/replies/ReplyPanel').default
const unexpected = () => assert.fail('Reply Tracker rendering must not perform an action')
const props = { email: 'reader@example.test', bn: false, enabled: false, tracked: 0, cards: [], unavailable: 0, checkedAt: null, busy: false, error: '',
  onEnable: unexpected, onDisable: unexpected, onCheck: unexpected, onCancel: unexpected, onOpen: unexpected, onDecision: unexpected }
const stamp = Date.UTC(2026, 11, 1, 7, 30)
const card = { taskId: 'task-1&extra=#fragment', title: 'Review the <proposal>', dueDate: '2026-12-05', receivedAt: stamp, count: 2, canFinish: false,
  threadId: 'private-thread', messageId: 'private-message', snippet: 'mail-preview' }
const render = changes => renderToStaticMarkup(createElement(ReplyPanel, { ...props, ...changes }))

test('an opted-out mailbox renders consent and setup without invoking actions or I/O', t => {
  t.mock.method(globalThis, 'fetch', unexpected)
  for (const method of ['getItem', 'setItem', 'removeItem']) t.mock.method(localStorage, method, unexpected)
  const html = render({})
  assert.match(html, /<section .*aria-labelledby=.*><header /)
  assert.match(html, /Reply Tracker/)
  assert.match(html, /reader@example\.test/)
  assert.match(html, /Enable reply checks/)
  assert.match(html, /No linked follow-ups yet/)
  assert.match(html, /checks only active follow-ups linked to this mailbox/)
  assert.match(html, /never open message bodies, mark mail as read, or change tasks/)
  assert.match(html, /not when the app is closed/)
  assert.doesNotMatch(render({ tracked: 1, cards: [card], checkedAt: stamp }), /<article|<time|Check replies now/)
})

test('reply slips use approved task titles, localized dates and counts, and only an original Task link', () => {
  for (const bn of [false, true]) {
    const html = render({ bn, enabled: true, tracked: 1, checkedAt: stamp, cards: [card] })
    assert.match(html, new RegExp(`lang="${bn ? 'bn' : 'en'}"`))
    assert.match(html, /<article .*aria-labelledby=/)
    assert.match(html, /Review the &lt;proposal&gt;/)
    assert.match(html, /dateTime="2026-12-01T07:30:00.000Z"/)
    assert.match(html, /dateTime="2026-12-05"/)
    assert.match(html, bn ? /২টি উত্তর/ : /2 replies/)
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(link => link[1]), ['/tasks/?task=task-1%26extra%3D%23fragment'])
    assert.match(html, bn ? /উত্তর খুলুন/ : /Open reply/)
    assert.match(html, bn ? /অপেক্ষায় রাখুন/ : /Keep waiting/)
    assert.match(html, bn ? /আমার উত্তর বাকি/ : /My reply is due/)
    assert.match(html, bn ? /disabled=""[^>]*>ফলো-আপ সম্পন্ন করুন/ : /disabled=""[^>]*>Finish follow-up/)
    assert.doesNotMatch(html, /<details[^>]*\sopen=|<dialog|private-thread|private-message|mail-preview/)
  }
})

test('checking, partial, and failed checks do not claim that there are no new replies', () => {
  const active = { enabled: true, tracked: 1 }
  const first = render(active)
  assert.match(first, /No replies checked yet/)
  assert.match(first, /Check replies now/)
  assert.match(first, /Turn off reply checks/)
  const checking = render({ ...active, busy: true })
  assert.match(checking, /Checking replies…/)
  assert.match(checking, /Cancel check/)
  const partial = render({ ...active, checkedAt: stamp, unavailable: 1 })
  assert.match(partial, /Partial check/)
  assert.match(partial, /1 follow-up could not be checked/)
  assert.match(partial, /missing, invalid, or unavailable/)
  const failure = render({ ...active, checkedAt: stamp, error: 'Could not check this mailbox.' })
  assert.match(failure, /role="alert">Could not check this mailbox\./)
  for (const notComplete of [first, checking, partial, failure]) assert.doesNotMatch(notComplete, /No new replies to review/)
  assert.match(render({ ...active, checkedAt: stamp }), /No new replies to review/)
})

test('an ongoing check pauses task decisions but preserves opening the reply and canceling', () => {
  const html = render({ enabled: true, tracked: 1, busy: true, cards: [{ ...card, canFinish: true }] })
  const buttons = [...html.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)]
  for (const label of ['My reply is due', 'Keep waiting', 'Finish follow-up']) assert.match(buttons.find(button => button[2] === label)[1], /disabled/)
  for (const label of ['Open reply', 'Cancel check']) assert.doesNotMatch(buttons.find(button => button[2].endsWith(label))[1], /disabled/)
})

test('invalid dates have a text fallback without inventing a timestamp or changing the Task link', () => {
  const html = render({ enabled: true, tracked: 1, checkedAt: Number.NaN, cards: [{ ...card, dueDate: '2026-02-30', receivedAt: Infinity }] })
  assert.match(html, /Last check: Not checked yet/)
  assert.match(html, /Time unavailable/)
  assert.match(html, /Date unavailable/)
  assert.doesNotMatch(html, /<time|2026-02-30/)
  assert.match(html, /\/tasks\/\?task=task-1%26extra%3D%23fragment/)
})
