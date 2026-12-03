const assert = require('node:assert/strict')
const test = require('node:test')
const { estimateBasket, scaledDecimal } = require('../src/features/market/basket.ts')
const { dhakaDay, DAM_REPORT_URL, BAJUS_PRICE_URL } = require('../src/features/market/catalog.ts')
const { validateMarketFeed, latestRetail, retailComparison, isOlderRetail, needsMetalReview } = require('../src/features/market/feed.ts')
const { compareDiamondQuotes, estimateJewelleryBill } = require('../src/features/market/jewellery.ts')
const {
  MARKET_PREFS_KEY, MARKET_CACHE_KEY, MAX_FEED_SIZE, readMarketPreferences, saveMarketPreferences, readCachedMarketFeed, loadMarketFeed, marketEndpoint,
} = require('../src/features/market/storage.ts')

const now = Date.parse('2026-12-03T08:00:00Z')

function snapshot(publishedAt = '2026-12-03T01:00:00Z', observedOn = '2026-12-03') {
  return {
    version: 1, publishedAt,
    markets: [{ id: 'test-market', nameBn: 'Test market', nameEn: 'Test market', districtBn: 'Test district', districtEn: 'Test district' }],
    retailReports: [{
      kind: 'retail', marketId: 'test-market', observedOn, sourceUrl: DAM_REPORT_URL,
      prices: [{ id: 'farm-eggs-red', unit: 'four', lowPaisa: 5000, highPaisa: 5400 }],
    }],
    metals: { effectiveOn: null, verifiedAt: publishedAt, sourceUrl: BAJUS_PRICE_URL, prices: [{ id: 'gold-22', paisaPerGram: 1_000_000 }] },
  }
}

test('bundled snapshot meets the same runtime contract as a fetched publisher snapshot', () => {
  const bundled = require('../public/market-prices.json')
  assert.ok(validateMarketFeed(bundled))
})

test('validated feed survives an offline-cache round trip and does not invent an effective date', () => {
  const feed = validateMarketFeed(snapshot(), now)
  assert.equal(feed.metals.effectiveOn, null)
  assert.equal(feed.metals.effectiveTime, undefined)
  assert.deepEqual(validateMarketFeed(JSON.parse(JSON.stringify(feed)), now), feed)
  assert.equal(latestRetail(feed, 'different-market'), null)
})

test('rejects invalid provenance, date, geography, units, prices and duplicate rows', () => {
  for (const mutate of [
    feed => { feed.publishedAt = '2026-12-03T12:00:00Z' },
    feed => { feed.retailReports[0].sourceUrl = 'https://market.dam.gov.bd.example/test' },
    feed => { feed.retailReports[0].sourceUrl = 'https://market.dam.gov.bd:1234/test' },
    feed => { feed.retailReports[0].observedOn = '2026-02-31' },
    feed => { feed.retailReports[0].observedOn = '2026-12-04' },
    feed => { feed.retailReports[0].marketId = 'another-market' },
    feed => { feed.retailReports[0].kind = 'wholesale' },
    feed => { feed.retailReports[0].prices[0].unit = 'kg' },
    feed => { feed.retailReports[0].prices[0].lowPaisa = 5100.01 },
    feed => { feed.retailReports[0].prices[0].highPaisa = 4999 },
    feed => { feed.retailReports[0].prices.push(feed.retailReports[0].prices[0]) },
    feed => { feed.retailReports.push(feed.retailReports[0]) },
    feed => { feed.markets.push(feed.markets[0]) },
    feed => { feed.metals.sourceUrl = 'https://evil@www.bajus.org/gold-price' },
    feed => { feed.metals.verifiedAt = '2026-12-03T02:00:00Z' },
    feed => { feed.metals.effectiveTime = '00:00' },
    feed => { feed.metals.effectiveOn = '2026-12-03'; feed.metals.effectiveTime = '08:00' },
  ]) {
    const feed = snapshot()
    mutate(feed)
    assert.equal(validateMarketFeed(feed, now), null, mutate.toString())
  }
})

test('uses Bangladesh dates for freshness and compares exact same-market, same-unit observations only', () => {
  const input = snapshot()
  const current = input.retailReports[0]
  input.retailReports.unshift({ ...current, observedOn: '2026-11-26' })
  input.retailReports.unshift({ ...current, observedOn: '2026-11-03', prices: [{ ...current.prices[0], unit: 'dozen' }] })
  const feed = validateMarketFeed(input, now)
  const latest = latestRetail(feed, 'test-market')
  assert.equal(latest.observedOn, '2026-12-03')
  assert.equal(dhakaDay(Date.parse('2026-12-03T18:00:00Z')), '2026-12-04')
  assert.equal(isOlderRetail(latest, now), false)
  assert.equal(isOlderRetail(latest, Date.parse('2026-12-03T18:00:00Z')), true)
  assert.equal(retailComparison(feed, latest, latest.prices[0], 7).report.observedOn, '2026-11-26')
  assert.equal(retailComparison(feed, latest, latest.prices[0], 30), null)
  assert.equal(needsMetalReview(feed.metals, now), false)
  assert.equal(needsMetalReview(feed.metals, now + 3 * 86_400_000), true)
})

test('basket converts counts, never kg to litre, and keeps manual and incomplete totals explicit', () => {
  const { prices } = snapshot().retailReports[0]
  prices.push({ id: 'soybean-oil', unit: 'kg', lowPaisa: 18_000, highPaisa: 18_000 })
  const result = estimateBasket({
    'farm-eggs-red': { quantity: '০.৫', unit: 'dozen', shopPrice: '' },
    'soybean-oil': { quantity: '2', unit: 'litre', shopPrice: '' },
    'rice-aman-medium': { quantity: '2.500', unit: 'kg', shopPrice: '৬০.৫০' },
    potato: { quantity: '0', unit: 'kg', shopPrice: '' },
    beef: { quantity: '1', unit: 'kg', shopPrice: '-5' },
  }, prices)
  assert.equal(result.priced, 2)
  assert.equal(result.personal, 1)
  assert.equal(result.missing, 3)
  assert.equal(result.lowPaisa, 22_625)
  assert.equal(result.highPaisa, 23_225)
  assert.equal(result.lines.find(line => line.id === 'soybean-oil').status, 'missing')
  assert.equal(result.lines.find(line => line.id === 'beef').status, 'invalid-price')
  assert.equal(estimateBasket({ 'farm-eggs-red': { quantity: '0.1', unit: 'piece', shopPrice: '' } }, prices).priced, 0)
  for (const invalid of ['2e3', '1,234', '1.234', '-20', 'Infinity', '0', '']) assert.equal(scaledDecimal(invalid, 2, 10_000_000), null)
})

test('saved market preferences recover valid selections without importing unknown products or units', () => {
  localStorage.setItem(MARKET_PREFS_KEY, '{malformed')
  assert.deepEqual(readMarketPreferences().favorites, [])
  assert.equal(saveMarketPreferences({ version: 1, marketId: null, favorites: [], basket: {} }), false)
  assert.equal(localStorage.getItem(MARKET_PREFS_KEY), '{malformed')
  localStorage.removeItem(MARKET_PREFS_KEY)
  assert.equal(saveMarketPreferences({ version: 1, marketId: 'test-market', favorites: ['gold-22', 'gold-22', 'bogus'], basket: {
    potato: { quantity: '1', shopPrice: '', unit: 'kg' },
    beef: { quantity: '1', shopPrice: '', unit: 'litre' },
  } }), true)
  assert.deepEqual(readMarketPreferences(), { version: 1, marketId: 'test-market', favorites: ['gold-22'], basket: { potato: { quantity: '1', shopPrice: '', unit: 'kg' } } })
  localStorage.removeItem(MARKET_PREFS_KEY)
})

test('jewellery estimates require explicit charges and compare diamonds only with matching origin and 4Cs', () => {
  const bill = { weight: '২.৫', rate: '5000', making: '500', tax: '250.5', stone: '0' }
  assert.deepEqual(estimateJewelleryBill(bill), { metalPaisa: 1_250_000, totalPaisa: 1_325_050 })
  assert.equal(estimateJewelleryBill({ ...bill, tax: '' }), null)
  const a = { origin: 'natural', carat: '0.50', cut: 'excellent', color: 'D', clarity: 'SI1', price: '20000' }
  const b = { ...a, carat: '০.৫', price: '23000' }
  assert.deepEqual(compareDiamondQuotes(a, b), { status: 'comparable', lower: 'A', differencePaisa: 300_000 })
  for (const change of [{ origin: 'lab' }, { carat: '0.55' }, { cut: 'good' }, { color: 'E' }, { clarity: 'VS1' }]) {
    assert.equal(compareDiamondQuotes(a, { ...b, ...change }).status, 'different')
  }
  assert.equal(compareDiamondQuotes(a, { ...b, color: '' }).status, 'incomplete')
})

test('preserves the last valid review on a failed or out-of-order update and honors deliberate withdrawals', async t => {
  const endpoint = marketEndpoint('https://example.test/market-prices.json')
  assert.equal(marketEndpoint('http://example.test/market-prices.json'), null)
  assert.equal(marketEndpoint('https://user:pass@example.test/'), null)
  const current = Date.now() - 10_000
  let status = 200
  let data = snapshot(new Date(current).toISOString(), dhakaDay(current))
  let overLimit = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, endpoint)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    return new Response(overLimit ? 'x'.repeat(MAX_FEED_SIZE + 1) : JSON.stringify(data), { status })
  })
  const signal = new AbortController().signal
  const load = () => loadMarketFeed(signal, endpoint)
  assert.equal((await load()).state, 'ready')
  assert.equal(readCachedMarketFeed(endpoint).publishedAt, data.publishedAt)
  assert.equal(readCachedMarketFeed('https://other.test/prices'), null)
  status = 503
  assert.equal((await load()).state, 'saved')
  status = 200
  overLimit = true
  assert.equal((await load()).state, 'saved')
  overLimit = false
  data = { version: 1, publishedAt: null, markets: [], retailReports: [], metals: null }
  assert.equal((await load()).state, 'saved')
  data.publishedAt = new Date(current - 1000).toISOString()
  assert.equal((await load()).state, 'saved')
  data.publishedAt = new Date(current + 1000).toISOString()
  const withdrawn = await load()
  assert.equal(withdrawn.state, 'ready')
  assert.equal(withdrawn.feed.retailReports.length, 0)
  assert.equal(readCachedMarketFeed(endpoint).metals, null)
  localStorage.removeItem(MARKET_CACHE_KEY)
})
