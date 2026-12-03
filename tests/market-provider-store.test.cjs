const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { initializeProvider, openProvider } = require('../services/market-provider/store.cjs')
const { validateMarketFeed } = require('../src/features/market/feed.ts')

const NOW = Date.parse('2026-12-03T06:00:00Z')
const ORIGIN = 'https://prices.example.test'
const ENDPOINT = `${ORIGIN}/market-prices.json`
const RIGHTS = 'private-approval-reference-123'
const SOURCE = 'https://market.dam.gov.bd/report/fixture'
const market = id => ({ id, nameBn: 'নমুনা বাজার', nameEn: `Fixture ${id}`, districtBn: 'নমুনা এলাকা', districtEn: 'Fixture district' })
const price = (id, paisa) => ({ id, unit: 'kg', lowPaisa: paisa, highPaisa: paisa })
const report = (marketId, observedOn, prices, fields = {}) => ({ kind: 'retail', marketId, observedOn, prices, sourceUrl: SOURCE, ...fields })
const snapshot = (retailReports, markets = [market('a')], extra = {}) => ({ version: 2, markets, retailReports, categories: [], products: [], metals: null, ...extra })

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'selfsync-market-provider-'))
  const database = path.join(root, 'prices.sqlite')
  const clients = []
  t.after(() => {
    for (const client of clients.reverse()) client.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  function connect(options) {
    const client = openProvider(database, options)
    clients.push(client)
    return client
  }
  return { database, connect }
}

function release(provider, source, now = NOW, mode = 'snapshot') {
  const draft = provider.stage(source, mode, RIGHTS, now)
  const preview = provider.review(draft.draftId)
  return provider.publish(draft.draftId, preview.approvalToken, now + 1)
}

test('initialization binds the public URL without overwriting an unrelated SQLite database', t => {
  const { database } = fixture(t)
  assert.throws(() => openProvider(database), /Run init/)
  for (const bad of ['http://prices.example.test', 'https://127.0.0.1', 'https://prices.example.test/sub', `${ORIGIN}?`, `${ORIGIN}:8443`]) {
    assert.throws(() => initializeProvider(database, bad), /public HTTPS origin/)
  }
  assert.equal(initializeProvider(database, ORIGIN), ENDPOINT)
  assert.equal(initializeProvider(database, `${ORIGIN}/`), ENDPOINT)
  assert.throws(() => initializeProvider(database, 'https://another.example.test'), /different publisher origin/)
  const unrelated = `${database}.other`
  const db = new DatabaseSync(unrelated)
  db.exec('CREATE TABLE unrelated(id INTEGER PRIMARY KEY);')
  db.close()
  assert.throws(() => initializeProvider(unrelated, ORIGIN), /existing unrelated SQLite/)
})

test('a dry-run draft never leaks; a reviewed publication is visible to a second read-only connection', t => {
  const { database, connect } = fixture(t)
  initializeProvider(database, ORIGIN)
  const operator = connect()
  const publicReader = connect({ readOnly: true })
  const data = snapshot([report('a', '2026-12-03', [price('potato', 5050)], { observedAt: '2026-12-03T04:00:00Z' })])
  assert.equal(publicReader.readCurrent(), null)
  assert.throws(() => operator.stage(data, 'snapshot', '', NOW), /permission reference/)
  const draft = operator.stage({ ...data, publishedAt: 'not a source observation' }, 'snapshot', RIGHTS, NOW)
  const preview = operator.review(draft.draftId)
  assert.equal(preview.permissionReference, RIGHTS)
  assert.equal(preview.changes.retailPrices.added[0].lowPaisa, 5050)
  assert.match(preview.approvalToken, /^[a-f0-9]{64}$/)
  assert.throws(() => publicReader.stage(data, 'snapshot', RIGHTS, NOW), /only read/)
  assert.throws(() => operator.publish(draft.draftId, '0'.repeat(64), NOW + 1), /token does not match/)
  assert.equal(publicReader.readCurrent(), null)
  const releaseInfo = operator.publish(draft.draftId, preview.approvalToken, NOW + 1)
  assert.equal(releaseInfo.revision, 1)
  const live = publicReader.readCurrent()
  assert.match(live.etag, /^"[a-f0-9]{64}"$/)
  assert.ok(!live.json.includes(RIGHTS))
  const body = JSON.parse(live.json)
  assert.ok(validateMarketFeed(body, NOW + 1, ENDPOINT))
  assert.equal(body.publishedAt, new Date(NOW + 1).toISOString())
  assert.equal(body.retailReports[0].observedOn, '2026-12-03')
  assert.equal(body.retailReports[0].observedAt, '2026-12-03T04:00:00.000Z')
  assert.equal(operator.review(draft.draftId).approvalToken, null)
  assert.throws(() => operator.publish(draft.draftId, preview.approvalToken, NOW + 2), /already been published/)
  assert.deepEqual(connect({ readOnly: true }).readCurrent(), live)
})

test('a competing review cannot overwrite an intervening release and identical snapshots are refused', t => {
  const { database, connect } = fixture(t)
  initializeProvider(database, ORIGIN)
  const a = connect(), b = connect()
  const data = value => snapshot([report('a', '2026-12-03', [price('potato', value)])])
  release(a, data(2000))
  assert.throws(() => a.stage(data(2000), 'snapshot', RIGHTS, NOW + 2), /No published data would change/)
  const staged = a.stage(data(2100), 'snapshot', RIGHTS, NOW + 2)
  const approval = a.review(staged.draftId).approvalToken
  release(b, data(2300), NOW + 3)
  const live = a.readCurrent()
  assert.equal(a.review(staged.draftId).state, 'stale')
  assert.throws(() => a.publish(staged.draftId, approval, NOW + 5), /newer revision/)
  assert.deepEqual(a.readCurrent(), live)
  assert.equal(JSON.parse(live.json).retailReports[0].prices[0].lowPaisa, 2300)
})

test('CSV corrections preserve uninvolved items and markets, with explicit report source and retention rules', t => {
  const { database, connect } = fixture(t)
  initializeProvider(database, ORIGIN)
  const provider = connect()
  release(provider, snapshot([
    report('a', '2026-11-02', [price('potato', 3500)]),
    report('a', '2026-11-03', [price('potato', 4000)]),
    report('a', '2026-12-03', [price('potato', 5000), price('onion-local', 7000)]),
    report('b', '2026-09-01', [price('potato', 3000)]),
  ], [market('a'), market('b')]))
  const input = snapshot([report('a', '2026-12-03', [price('potato', 5200)])])
  const wrongSource = snapshot([report('a', '2026-12-03', [price('potato', 5200)], { sourceUrl: `${SOURCE}-other` })])
  assert.throws(() => provider.stage(wrongSource, 'csv', RIGHTS, NOW + 2), /different source/)
  const draft = provider.stage(input, 'csv', RIGHTS, NOW + 2)
  const review = provider.review(draft.draftId)
  assert.equal(review.changes.retailPrices.changed[0].after.lowPaisa, 5200)
  assert.equal(review.changes.retailPrices.removed[0].observedOn, '2026-11-02')
  provider.publish(draft.draftId, review.approvalToken, NOW + 3)
  const body = JSON.parse(provider.readCurrent().json)
  assert.deepEqual(body.retailReports.map(r => [r.marketId, r.observedOn]), [['a', '2026-12-03'], ['a', '2026-11-03'], ['b', '2026-09-01']])
  assert.equal(body.retailReports[0].prices.find(row => row.id === 'onion-local').lowPaisa, 7000)
  assert.throws(() => provider.stage(snapshot([report('a', '2026-11-02', [price('potato', 3500)])]), 'csv', RIGHTS, NOW + 4), /31-day history/)
})

test('unauthorized sources and failed staging leave published amounts unchanged; actual channel supports deliberate withdrawal', t => {
  const { database, connect } = fixture(t)
  initializeProvider(database, ORIGIN)
  const provider = connect()
  const named = report('a', '2026-12-03', [price('potato', 3900)])
  release(provider, snapshot([named]))
  const live = provider.readCurrent()
  for (const report of [
    { ...named, sourceUrl: 'https://outside.example.test/observation' },
    { ...named, kind: 'wholesale' },
    { ...named, prices: [] },
    { ...named, observedOn: '2026-12-04' },
  ]) assert.throws(() => provider.stage(snapshot([report]), 'snapshot', RIGHTS, NOW + 3), /validation|cannot be empty/)
  assert.deepEqual(provider.readCurrent(), live)
  release(provider, snapshot([], []), NOW + 4)
  const withdrawal = JSON.parse(provider.readCurrent().json)
  assert.ok(withdrawal.publishedAt)
  assert.deepEqual(withdrawal.retailReports, [])
  assert.ok(validateMarketFeed(withdrawal, NOW + 5, ENDPOINT))
})
