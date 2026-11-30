const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const css = require.resolve('@/features/mail/jobs/jobs.css')
require.cache[css] = { loaded: true, exports: {} }
const Panel = require('@/features/mail/jobs/JobsPanel').default
const unexpected = () => assert.fail('Rendering the tracker must not perform an action')
const props = { email: 'reader@example.test', enabled: false, bn: false, cards: [], lastSync: null, busy: false, progress: 0, error: '',
  onEnable: unexpected, onDisable: unexpected, onEdit: unexpected, onRemind: unexpected, onOpen: unexpected, onSync: unexpected, onCancel: unexpected }
const card = { id: 'private-card', threadKeys: ['private-thread'], messageId: 'private-source', threadId: 'private-thread', reference: '',
  company: '', role: '', stage: null, reason: 'manual', review: false, appliedAt: null, latestAt: null, lastReplyAt: null, history: [], messages:[{id:'private-source',threadId:'private-thread',sent:false,date:null}] }
const render = changes => renderToStaticMarkup(createElement(Panel, { ...props, ...changes }))

test('manual records stay visible and erasable without opting into scans, in both languages', t => {
  t.mock.method(globalThis, 'fetch', unexpected); t.mock.method(localStorage, 'getItem', unexpected); t.mock.method(localStorage, 'setItem', unexpected)
  for (const bn of [false, true]) {
    const html = render({ bn, cards: [card] })
    assert.match(html, /<article /); assert.match(html, /reader@example\.test/)
    assert.match(html, bn ? /সম্পর্কিত চিঠি/ : /Related messages/)
    assert.match(html, bn ? /স্বয়ংক্রিয় ট্র্যাকিং বন্ধ/ : /Automatic tracking is off/)
    assert.match(html, bn ? /আবেদন ট্র্যাকিং চালু করুন/ : /Enable job tracking/)
    assert.match(html, bn ? /ট্র্যাকিংয়ের তথ্য মুছুন/ : /Erase tracking data/)
    assert.match(html, bn ? /প্রতিষ্ঠানের নাম উল্লেখ নেই/ : /Company not listed/); assert.match(html, bn ? /পদের নাম উল্লেখ নেই/ : /Role not listed/)
    assert.doesNotMatch(html, /private-|<time|<dialog|Save follow-up task|ফলো-আপ কাজ রাখুন/)
  }
})

test('a receipt shows its own dates and evidence, never an invented application date', () => {
  const stamp = Date.UTC(2026, 10, 28, 12)
  const html = render({ enabled: true, lastSync: stamp, busy: true, progress: 12, error: 'Last request stopped.', cards: [{ ...card,
    stage: 'acknowledged', reason: 'receipt', lastReplyAt: stamp, latestAt: stamp, history: [{ stage: 'acknowledged', date: stamp }] }] })
  assert.match(html, /Application date<\/dt><dd>Not recorded<\/dd>/)
  for (const label of ['Last reply', 'Latest activity']) assert.ok(html.includes(`${label}</dt><dd><time`))
  assert.match(html, /Application received/); assert.match(html, /does not mean you were hired/); assert.match(html, /Stage history/)
  assert.match(html, /Last successful sync: <time/); assert.match(html, /Messages checked: 12/); assert.match(html, /Cancel sync/)
  assert.match(html, /role="alert">Last request stopped\./)
})

test('uncertain recruiter mail requires confirmation before a task can be proposed', () => {
  for (const bn of [false, true]) {
    const html = render({ enabled: true, bn, cards: [{ ...card, review: true, reason: 'recruiter' }] })
    assert.match(html, bn ? /আবেদন নিশ্চিত করুন/ : /Confirm application/)
    assert.match(html, bn ? /আপনি আবেদন করেছেন কি না/ : /not evidence that you applied/)
    assert.doesNotMatch(html, /Follow up in 5 days|৫ দিন পরে ফলো-আপ|<form/)
  }
})
