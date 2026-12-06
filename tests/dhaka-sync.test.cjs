const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DAM_URL, DHAKA_MARKET } = require('../services/market-provider/dhaka-bulletin.cjs')
const { fetchDhakaBulletin, syncDhaka } = require('../services/market-provider/dhaka-sync.cjs')
const { initializeProvider, openProvider } = require('../services/market-provider/store.cjs')

const NOW = Date.parse('2026-12-06T08:18:00Z')
const TODAY = '2026-12-06'
const RIGHTS = 'test-fixture-approval'
const DAYS = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']

function report(observedOn, lowPaisa = 2200) {
  return { kind: 'retail', marketId: DHAKA_MARKET.id, sourceUrl: DAM_URL, observedOn,
    prices: [{ id: 'potato', unit: 'kg', lowPaisa, highPaisa: lowPaisa + 800 }] }
}

function snapshot(reports = [report(TODAY)]) {
  return { version: 2, markets: [DHAKA_MARKET], categories: [], products: [], retailReports: reports, metals: null }
}

function bulletin(observedOn = TODAY, low = 2200, overrides = {}) {
  return { observedOn, complete: true, skippedLabels: [], snapshot: snapshot([report(observedOn, low)]), ...overrides }
}

function fixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dhaka-market-sync-'))
  const file = path.join(folder, 'provider.sqlite')
  initializeProvider(file, 'https://prices.example.test')
  const provider = openProvider(file)
  t.after(() => { provider.close(); fs.rmSync(folder, { recursive: true, force: true }) })
  return provider
}

function seedApproved(provider, body, publishAt = NOW - 999) {
  const draft = provider.stage(body, 'snapshot', RIGHTS, publishAt - 1)
  const review = provider.review(draft.draftId)
  provider.publish(draft.draftId, review.approvalToken, publishAt)
}

test('fetch only calls the exact official URL, with redirects blocked and a bounded HTML body', async () => {
  const fake = response => async (url, options) => {
    assert.equal(url, DAM_URL)
    assert.equal(options.redirect, 'error')
    return response
  }
  await assert.rejects(fetchDhakaBulletin({ request: fake(new Response('Unavailable', { status: 503 })) }), /HTTP 503/)
  await assert.rejects(fetchDhakaBulletin({ request: fake(new Response('different type')) }), /not an HTML bulletin/)
  await assert.rejects(fetchDhakaBulletin({ request: fake(new Response('x'.repeat(1024 * 1024 + 1), { headers: { 'Content-Type': 'text/html' } })) }), /download limit/)
})

test('an older source observation never creates a draft or relabels dates', () => {
  const provider = { readCurrent: () => assert.fail('stale collection read the database') }
  const result = syncDhaka(provider, bulletin('2026-12-03'), { rightsRef: RIGHTS, autoPublish: true, clock: () => NOW })
  assert.equal(result.state, 'stale')
  assert.equal(result.observedOn, '2026-12-03')
  assert.equal(result.today, TODAY)
})

test('daily collection stages the exact dated report once, without changing the public feed', t => {
  const provider = fixture(t)
  const first = syncDhaka(provider, bulletin(), { rightsRef: RIGHTS, clock: () => NOW })
  assert.equal(first.state, 'staged')
  assert.equal(provider.readCurrent(), null)
  const second = syncDhaka(provider, bulletin(), { rightsRef: RIGHTS, clock: () => NOW + 500 })
  assert.equal(second.reused, true)
  assert.equal(second.draftId, first.draftId)
  const review = provider.review(first.draftId)
  assert.deepEqual(review.changes.markets.added, [DHAKA_MARKET])
  assert.equal(review.changes.retailPrices.added[0].observedOn, TODAY)
  assert.equal(review.changes.retailPrices.added[0].observedAt, undefined)
})

test('collection never overwrites another market or a more precise same-day Dhaka observation', t => {
  const provider = fixture(t)
  const outside = { ...DHAKA_MARKET, id: 'other-city', nameEn: 'Other city' }
  seedApproved(provider, { ...snapshot([{ ...report('2026-12-05'), marketId: outside.id }]), markets: [outside] })
  const previous = provider.readCurrent()
  assert.throws(() => syncDhaka(provider, bulletin(), { rightsRef: RIGHTS, clock: () => NOW }), /only updates a Dhaka/)
  assert.deepEqual(provider.readCurrent(), previous)
  const timed = { ...report(TODAY), observedAt: '2026-12-06T04:00:00Z' }
  seedApproved(provider, snapshot([timed]), NOW - 998)
  assert.throws(() => syncDhaka(provider, bulletin(), { rightsRef: RIGHTS, clock: () => NOW }), /timed Dhaka observation already exists/)
})

test('opt-in automatic release succeeds after seven comparable reviewed days and is idempotent', t => {
  const provider = fixture(t)
  seedApproved(provider, snapshot(DAYS.map(day => report(day))))
  const options = { rightsRef: RIGHTS, autoPublish: true, clock: () => NOW }
  const first = syncDhaka(provider, bulletin(TODAY, 2400), options)
  assert.equal(first.state, 'published')
  const live = JSON.parse(provider.readCurrent().json)
  assert.equal(live.retailReports[0].observedOn, TODAY)
  assert.equal(live.retailReports[0].prices[0].lowPaisa, 2400)
  assert.equal(live.retailReports.length, 8)
  assert.equal(syncDhaka(provider, bulletin(TODAY, 2400), options).state, 'unchanged')
  const correction = syncDhaka(provider, bulletin(TODAY, 2500), { ...options, clock: () => NOW + 500 })
  assert.equal(correction.state, 'staged')
  assert.ok(correction.reasons.some(reason => reason.includes('same-day')))
})

test('insufficient reviewed history, partial catalogues, and price spikes all stay as private drafts', t => {
  const provider = fixture(t)
  const options = { rightsRef: RIGHTS, autoPublish: true, clock: () => NOW }
  const first = syncDhaka(provider, bulletin(), options)
  assert.equal(first.state, 'staged')
  assert.match(first.reasons.join(' '), /7 complete dated DAM bulletins/)
  assert.equal(provider.readCurrent(), null)
  seedApproved(provider, snapshot(DAYS.map(day => report(day))))
  const prior = provider.readCurrent()
  const partial = syncDhaka(provider, bulletin(TODAY, 2600, { complete: false, skippedLabels: ['unknown item'] }), options)
  assert.equal(partial.state, 'staged')
  assert.match(partial.reasons.join(' '), /complete supported product list/)
  const spike = syncDhaka(provider, bulletin(TODAY, 10000), options)
  assert.equal(spike.state, 'staged')
  assert.match(spike.reasons.join(' '), /more than 50%: potato/)
  assert.deepEqual(provider.readCurrent(), prior)
})

test('a collector cannot stage its older merge after another process releases new prices', t => {
  const provider = fixture(t)
  const priorEtag = provider.readCurrent()?.etag ?? null
  seedApproved(provider, snapshot([report('2026-12-05')]))
  assert.throws(() => provider.stage(snapshot(), 'snapshot', RIGHTS, NOW, { expectedEtag: priorEtag, reuseDraft: true }), /changed during collection/)
})
