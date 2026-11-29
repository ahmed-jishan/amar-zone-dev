const test = require('node:test')
const assert = require('node:assert/strict')
const { decodeCapture, openCaptureInbox, MAX_TEXT, LIFETIME_MS } = require('@/features/capture/capture')
const { captureWriter } = require('@/features/capture/save')

const now = 10_000
const share = (overrides = {}) => ({ id: 1, source: 'share', action: 'send', mime: 'text/plain',
  text: 'Read chapter three', truncated: false, expiresAt: now + LIFETIME_MS, ...overrides })
const widget = action => ({ id: 2, source: 'widget', action, expiresAt: now + LIFETIME_MS })

function fixture(take) {
  const state = { time: now, visible: true, slot: null, reads: 0, previews: [], routes: [], released: [], errors: 0 }
  state.inbox = openCaptureInbox({
    now: () => state.time, visible: () => state.visible,
    take: async () => { state.reads++; if (take) return take(); const value = state.slot; state.slot = null; return value },
    preview: value => state.previews.push(value), navigate: route => state.routes.push(route),
    release: id => state.released.push(id), unavailable: () => state.errors++,
  })
  return state
}

test('only exact fresh source/action/MIME combinations are decoded; shared URLs stay literal', () => {
  const text = '<b>Meeting</b> https://example.invalid/letter'
  const result = decodeCapture(share({ text: ` ${text}\r\n\u0000\u202avol. 2\u202c `, route: '/money/' }), now)
  assert.deepEqual(result, { id: 1, source: 'share', text: `${text}\nvol. 2`, truncated: false, expiresAt: now + LIFETIME_MS })
  for (const invalid of [null, {}, [], share({ source: 'notification' }), share({ action: 'view' }),
    share({ source: 'widget', action: 'task' }), share({ mime: 'text/html' }), share({ action: 'send_multiple' }),
    share({ text: ['a', 'b'] }), share({ text: ' \u0000\t' }), share({ truncated: 'false' }), share({ id: 0 }),
    share({ expiresAt: now }), share({ expiresAt: now - 1 }), share({ expiresAt: now + LIFETIME_MS + 1 }),
    share({ expiresAt: Infinity }), widget('https://example.invalid'), widget('/tasks/?action=add')]) {
    assert.equal(decodeCapture(invalid, now), null)
  }
})

test('limits UTF-16 input without splitting a pair or stripping Bengali joiners', () => {
  const before = 'x'.repeat(MAX_TEXT - 1)
  const result = decodeCapture(share({ text: before + '\ud83d\ude00tail' }), now)
  assert.equal(result.text, before)
  assert.equal(result.truncated, true)
  assert.equal(decodeCapture(share({ text: 'ক্\u200dষ' }), now).text, 'ক্\u200dষ')
  assert.equal(decodeCapture(share({ text: before + 'x' }), now).truncated, false)
  assert.equal(decodeCapture(share({ truncated: true }), now).truncated, true)
})

test('unavailable or invisible session does not preview; cancel and stale confirm have zero writes', async () => {
  const f = fixture()
  const length = localStorage.length
  f.slot = share()
  f.visible = false
  await f.inbox.pull()
  assert.equal(f.reads, 0)
  f.visible = true
  await f.inbox.pull()
  const draft = f.previews[0]
  assert.equal(draft.text, 'Read chapter three')
  assert.equal(localStorage.length, length)
  f.inbox.cancel(draft)
  let writes = 0
  assert.equal(f.inbox.confirm(draft.id, () => ++writes), 'stale')
  assert.equal(writes, 0)
  assert.equal(localStorage.length, length)
  assert.deepEqual(f.released, [1])
  assert.deepEqual(f.routes, [])
  f.slot = { unavailable: true }
  await f.inbox.pull()
  await Promise.resolve()
  assert.equal(f.errors, 1)
  assert.equal(f.previews.at(-1), null)
})

test('widget opens only constant post-unlock destinations and never creates a record', async () => {
  const f = fixture()
  const length = localStorage.length
  for (const action of ['task', 'expense']) {
    f.slot = { ...widget(action), route: 'https://example.invalid', url: '/settings/' }
    await f.inbox.pull()
  }
  await f.inbox.pull()
  assert.deepEqual(f.routes, ['/tasks/?action=add', '/money/?action=expense'])
  assert.equal(f.previews.length, 0)
  assert.equal(localStorage.length, length)
})

test('repeated wakeups do not replace the visible decision; only the latest pending intent follows', async () => {
  const f = fixture()
  f.slot = share()
  await Promise.all(Array.from({ length: 20 }, () => f.inbox.pull()))
  const first = f.previews[0]
  assert.equal(f.reads, 1)
  for (let i = 2; i <= 20; i++) { f.slot = share({ id: i, text: `fixture ${i}` }); await f.inbox.pull() }
  assert.equal(f.previews.length, 1)
  f.inbox.cancel(first)
  await Promise.resolve()
  const latest = f.previews.at(-1)
  assert.equal(latest.text, 'fixture 20')
  const writes = []
  const writer = text => { writes.push(text); return true }
  assert.equal(f.inbox.confirm(first.id, writer), 'stale')
  assert.equal(f.inbox.confirm(latest.id, writer), 'saved')
  assert.equal(f.inbox.confirm(latest.id, writer), 'stale')
  assert.deepEqual(writes, ['fixture 20'])
  assert.deepEqual(f.released, [1, 20])
})

test('relock during a native reply, pending writer, or expired preview cannot redisplay or write', async () => {
  for (const value of [share(), widget('expense')]) {
    let deliver
    const f = fixture(() => new Promise(resolve => { deliver = resolve }))
    const reading = f.inbox.pull()
    f.inbox.close()
    deliver(value)
    await reading
    assert.deepEqual(f.previews, [])
    assert.deepEqual(f.routes, [])
    assert.deepEqual(f.released, value.source === 'share' ? [1] : [])
  }
  for (const interrupt of [f => f.inbox.close(), f => f.inbox.discard(), f => { f.visible = false },
    f => { f.time += LIFETIME_MS }]) {
    const f = fixture()
    f.slot = share()
    await f.inbox.pull()
    const item = f.previews[0]
    interrupt(f)
    let writes = 0
    assert.equal(f.inbox.confirm(item.id, () => ++writes), 'stale')
    assert.equal(writes, 0)
    assert.deepEqual(f.released, [1])
  }
})

test('explicit saves create one ordinary inbox task or one text note; title shortening preserves the body', async () => {
  const f = fixture()
  const firstLine = 'x'.repeat(119) + '\ud83d\ude00'
  const text = `${firstLine}\nhttps://example.invalid is text, not a route.`
  for (const target of ['task', 'note']) {
    f.slot = share({ id: target === 'task' ? 3 : 4, text })
    await f.inbox.pull()
    const item = f.previews.at(-1)
    const write = await captureWriter(target)
    assert.equal(f.inbox.confirm(item.id, write), 'saved')
    assert.equal(f.inbox.confirm(item.id, write), 'stale')
  }
  const tasks = JSON.parse(localStorage.getItem('selfsync-tasks')).state.tasks
  assert.equal(tasks.length, 1)
  assert.equal(tasks[0].title, 'x'.repeat(119))
  assert.equal(tasks[0].description, text)
  assert.equal(tasks[0].status, 'inbox')
  assert.equal(tasks[0].completed, false)
  assert.deepEqual(tasks[0].reminders, [])
  const notes = JSON.parse(localStorage.getItem('az-notes'))
  assert.equal(notes.length, 1)
  assert.equal(notes[0].type, 'text')
  assert.equal(notes[0].body, text)
  assert.equal(notes[0].url, undefined)
  assert.deepEqual(f.routes, [])
})

test('a proven refusal retains the review, but an ambiguous write cannot be replayed', async () => {
  const f = fixture()
  f.slot = share()
  await f.inbox.pull()
  const item = f.previews[0]
  assert.equal(f.inbox.confirm(item.id, () => false), 'refused')
  assert.equal(f.previews.at(-1), item)
  assert.deepEqual(f.released, [])
  assert.equal(f.inbox.confirm(item.id, () => {
    assert.equal(f.inbox.confirm(item.id, () => true), 'stale')
    throw new Error('fixture storage full')
  }), 'failed')
  assert.equal(f.inbox.confirm(item.id, () => true), 'stale')
  assert.deepEqual(f.released, [1])
  await assert.rejects(() => captureWriter('https://example.invalid'))
})
