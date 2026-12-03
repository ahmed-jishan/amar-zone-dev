const assert = require('node:assert/strict')
const test = require('node:test')
const { startMarketSync } = require('../src/features/market/marketSync.ts')

const start = Date.parse('2026-12-03T08:00:00Z')
const minute = 60_000
const coalesce = 150
const unavailable = { feed: null, state: 'unreachable' }

function feed(publishedAt, version = 1) {
  return { version, publishedAt, markets: [], retailReports: [], metals: null }
}

const older = feed('2026-12-02T06:00:00Z')
const current = feed('2026-12-03T06:00:00Z')
const newer = feed('2026-12-03T07:00:00Z', 2)
const ready = feed => ({ feed, state: 'ready' })

function fixture(t, { cached = null, visible = true, online = true } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: start })
  const requests = []
  let view
  const sync = startMarketSync({
    cached,
    available: () => visible && online,
    load: signal => new Promise((resolve, reject) => requests.push({ signal, resolve, reject })),
    onChange: snapshot => { view = snapshot },
  })
  t.after(sync.stop)
  return {
    ...sync,
    requests,
    get view() { return view },
    advance(ms) { t.mock.timers.tick(ms) },
    visible(value) { visible = value; sync.updateAvailability() },
    online(value) { online = value; sync.updateAvailability() },
    async respond(data) { requests.at(-1).resolve(data); await Promise.resolve() },
    async reject() { requests.at(-1).reject(new Error('Network failed')); await Promise.resolve() },
  }
}

test('initial and duplicate foreground signals coalesce; polling and manual refresh keep displayed data during checks', async t => {
  const f = fixture(t, { cached: older })
  assert.equal(f.view.state, 'saved')
  assert.equal(f.view.feed, older)
  assert.equal(f.view.checkedAt, null)
  f.advance(coalesce - 1)
  f.visible(true)
  f.online(true)
  assert.equal(f.requests.length, 0)
  f.advance(1)
  assert.equal(f.requests.length, 1)
  assert.equal(f.view.checking, true)
  assert.equal(f.view.state, 'saved')
  f.refresh()
  f.advance(5 * minute)
  assert.equal(f.requests.length, 1)
  await f.respond(ready(current))
  assert.equal(f.view.state, 'ready')
  assert.equal(f.view.priorFeed, older)
  assert.equal(f.view.checkedAt, Date.now())
  f.advance(5 * minute - 1)
  assert.equal(f.requests.length, 1)
  f.advance(1)
  assert.equal(f.requests.length, 2)
  assert.equal(f.view.checking, true)
  assert.equal(f.view.state, 'ready')
  assert.equal(f.view.feed, current)
  await f.respond(ready(current))
  f.refresh()
  f.refresh()
  assert.equal(f.requests.length, 3)
  await f.respond(ready(current))
  f.advance(5 * minute)
  assert.equal(f.requests.length, 4)
})

test('hide, offline and stop cancel work; a late aborted response cannot overlap or update the view', async t => {
  const f = fixture(t, { cached: older, visible: false })
  f.refresh()
  f.advance(20 * minute)
  assert.equal(f.requests.length, 0)
  f.visible(true)
  f.advance(coalesce)
  f.visible(false)
  assert.equal(f.requests[0].signal.aborted, true)
  assert.equal(f.view.checking, false)
  f.visible(true)
  f.online(true)
  f.refresh()
  f.advance(20 * minute)
  assert.equal(f.requests.length, 1)
  await f.respond(ready(newer))
  assert.equal(f.view.feed, older)
  assert.equal(f.view.checkedAt, null)
  f.advance(coalesce)
  assert.equal(f.requests.length, 2)
  f.online(false)
  assert.equal(f.requests[1].signal.aborted, true)
  await f.reject()
  f.refresh()
  f.advance(20 * minute)
  assert.equal(f.requests.length, 2)
  f.online(true)
  f.advance(coalesce)
  await f.respond(ready(current))
  f.visible(false)
  f.advance(20 * minute)
  assert.equal(f.requests.length, 3)
  f.visible(true)
  f.advance(coalesce)
  const last = f.view
  f.stop()
  assert.equal(f.requests[3].signal.aborted, true)
  await f.respond(ready(newer))
  f.refresh()
  f.advance(20 * minute)
  assert.equal(f.requests.length, 4)
  assert.equal(f.view, last)
})

test('failed checks keep the previous report and back off by 5, 10, then at most 20 minutes', async t => {
  const f = fixture(t, { cached: current })
  f.advance(coalesce)
  for (const delay of [5, 10, 20, 20]) {
    if (delay === 10) await f.reject()
    else await f.respond(unavailable)
    const count = f.requests.length
    assert.equal(f.view.state, 'saved')
    assert.equal(f.view.feed, current)
    assert.equal(f.view.checkedAt, null)
    f.advance(delay * minute - 1)
    assert.equal(f.requests.length, count)
    f.advance(1)
    assert.equal(f.requests.length, count + 1)
  }
  await f.respond(unavailable)
  f.refresh()
  assert.equal(f.requests.length, 6)
  await f.respond(ready(current))
  f.advance(5 * minute)
  assert.equal(f.requests.length, 7)
})

test('checks note local time only for accepted dated releases and keep one strictly older snapshot', async t => {
  const f = fixture(t, { online: false })
  assert.equal(f.view.state, 'unreachable')
  f.refresh()
  f.advance(20 * minute)
  assert.equal(f.requests.length, 0)
  f.online(true)
  f.advance(coalesce)
  const placeholder = feed(null)
  await f.respond(ready(placeholder))
  assert.equal(f.view.feed, placeholder)
  assert.equal(f.view.checkedAt, null)
  f.refresh()
  await f.respond(ready(current))
  const checkedAt = f.view.checkedAt
  assert.equal(checkedAt, Date.now())
  assert.equal(f.view.priorFeed, null)
  for (const result of [ready(older), ready(placeholder), { feed: older, state: 'saved' }]) {
    f.advance(1)
    f.refresh()
    await f.respond(result)
    assert.equal(f.view.feed, current)
    assert.equal(f.view.state, 'saved')
    assert.equal(f.view.checkedAt, checkedAt)
    assert.equal(f.view.priorFeed, null)
  }
  f.refresh()
  await f.respond(ready(newer))
  assert.equal(f.view.feed, newer)
  assert.equal(f.view.priorFeed, current)
  f.advance(1)
  f.refresh()
  await f.respond(ready(feed('2026-12-03T07:00:00.000Z', 2)))
  assert.equal(f.view.priorFeed, current)
  assert.equal(f.view.checkedAt, Date.now())
})
