const assert = require('node:assert/strict')
const test = require('node:test')
const { renderToStaticMarkup } = require('react-dom/server')
const { estimateBasket } = require('../src/features/market/basket.ts')
const { BAJUS_PRICE_URL, DAM_REPORT_URL, dhakaDay, PRODUCT_IDS } = require('../src/features/market/catalog.ts')
const { isDamSource, latestRetail, marketCatalog, previousRetailComparison, retailComparison, validateMarketFeed } = require('../src/features/market/feed.ts')
const MarketBasket = require('../src/features/market/MarketBasket.tsx').default
const {
  BUNDLED_MARKET_FEED, MARKET_CACHE_KEY, MARKET_PREFS_KEY, MAX_FEED_SIZE, loadMarketFeed, marketEndpoint,
  readCachedMarketFeed, readMarketPreferences, saveMarketPreferences,
} = require('../src/features/market/storage.ts')

const ORIGIN = 'https://publisher.example.test'
const ENDPOINT = `${ORIGIN}/releases/market-prices.json`
const SOURCE = `${ORIGIN}/reports/dhaka.pdf`
const NOW = Date.parse('2026-12-03T08:00:00Z')
const PUBLISHED_AT = '2026-12-03T02:00:00Z'
const MARKET = { id: 'test-market', nameBn: 'Test market', nameEn: 'Test market', districtBn: 'Test district', districtEn: 'Test district' }
const CATEGORY = { id: 'fish', bn: '\u09AE\u09BE\u099B', en: 'Fish' }
const PRODUCT = { id: 'item-river-fish', bn: '\u09A8\u09A6\u09C0\u09B0 \u09AE\u09BE\u099B', en: 'River fish', categoryId: 'fish', units: ['kg', 'piece'] }
const PRICE = { id: PRODUCT.id, unit: 'kg', lowPaisa: 35_000, highPaisa: 38_000 }

function report(fields = {}) {
  return {
    kind: 'retail', marketId: MARKET.id, observedOn: '2026-12-03', observedAt: '2026-12-02T18:15:00Z',
    sourceUrl: SOURCE, prices: [{ ...PRICE }], ...fields,
  }
}

function snapshot(fields = {}) {
  return {
    version: 2, publishedAt: PUBLISHED_AT, categories: [{ ...CATEGORY }], products: [{ ...PRODUCT, units: [...PRODUCT.units] }],
    markets: [{ ...MARKET }], retailReports: [report()], metals: null, ...fields,
  }
}

const validate = (input, endpoint = ENDPOINT) => validateMarketFeed(input, NOW, endpoint)

test('v1 keeps its original JSON shape and receives only the built-in catalogue', () => {
  const retail = report({ sourceUrl: DAM_REPORT_URL, prices: [{ ...PRICE, id: 'potato' }] })
  delete retail.observedAt
  const legacy = { version: 1, publishedAt: PUBLISHED_AT, markets: [MARKET], retailReports: [retail], metals: null }
  const feed = validate(legacy)
  assert.deepEqual(feed, legacy)
  assert.deepEqual(marketCatalog(feed), marketCatalog(null))
  const { products, categories } = marketCatalog(feed)
  assert.deepEqual(categories.map(({ id, en }) => [id, en]), [
    ['staples', 'Rice, pulses & flour'], ['pantry', 'Oil & pantry'], ['produce', 'Vegetables'], ['proteins', 'Eggs & meat'],
  ])
  assert.deepEqual(products.map(product => product.id), PRODUCT_IDS)
  assert.equal(products.find(product => product.id === 'wheat-flour-packaged').categoryId, 'staples')
  assert.equal(products.find(product => product.id === 'salt-iodized-packaged').categoryId, 'pantry')
  assert.equal(products.find(product => product.id === 'garlic-local').categoryId, 'produce')
  assert.equal(products.find(product => product.id === 'farm-eggs-red').categoryId, 'proteins')
  assert.equal(latestRetail(validate(require('../public/market-prices.json')), MARKET.id), null)
  assert.equal(validate({ ...legacy, retailReports: [report({ sourceUrl: DAM_REPORT_URL })] }), null)
  assert.equal(validate({ ...legacy, retailReports: [{ ...retail, sourceUrl: SOURCE }] }), null)
})

test('v2 merges bilingual declarations and sorts exact times without inventing date-only times or inventory', () => {
  const early = report()
  const dateOnly = report({ observedAt: undefined })
  const current = report({ observedAt: '2026-12-03T01:00:00.250Z', inStock: true })
  const remoteImage = `${ORIGIN}/images/fish.webp`
  const bundledImage = '/market-images/produce/papaya.png'
  const input = snapshot({
    products: [
      { ...PRODUCT, imageUrl: remoteImage, inStock: true },
      { id: 'item-papaya', bn: '\u09AA\u09C7\u0981\u09AA\u09C7', en: 'Papaya', categoryId: 'produce', units: ['kg'], imageUrl: bundledImage },
    ],
    retailReports: [early, dateOnly, current],
  })
  const feed = validate(input)
  assert.ok(feed)
  const { categories, products } = marketCatalog(feed)
  assert.deepEqual(categories.at(-1), CATEGORY)
  assert.deepEqual(products.slice(-2), [{ ...PRODUCT, imageUrl: remoteImage }, input.products[1]])
  assert.equal(feed.retailReports.at(-1).observedOn, '2026-12-03')
  assert.equal(Object.hasOwn(feed.retailReports.at(-1), 'observedAt'), false)
  assert.equal(Object.hasOwn(latestRetail(feed, MARKET.id), 'inStock'), false)
  assert.equal(latestRetail(feed, MARKET.id).observedAt, current.observedAt)
  assert.deepEqual(validate(JSON.parse(JSON.stringify(feed))), feed)
  input.retailReports.reverse()
  assert.deepEqual(validate(input), feed)
})

test('v2 rejects ambiguous declarations, prototype keys, bad slugs and nonmatching units', () => {
  for (const mutate of [
    input => { delete input.categories },
    input => { delete input.products },
    input => { input.categories.push({ ...CATEGORY }) },
    input => { input.categories[0].id = 'produce' },
    input => { input.categories[0].id = 'constructor' },
    input => { input.categories[0].bn = '' },
    input => { input.products.push({ ...PRODUCT }) },
    input => { input.products[0].id = 'potato' },
    input => { input.products[0].id = 'item-__proto__' },
    input => { input.products[0].id = 'item-NOT-a-slug' },
    input => { input.products[0].id = `item-${'s'.repeat(60)}` },
    input => { input.products[0].en = 's'.repeat(101) },
    input => { input.products[0].bn = 'name\u0000' },
    input => { input.products[0].categoryId = '__proto__' },
    input => { input.products[0].units = [] },
    input => { input.products[0].units = ['kg', 'kg'] },
    input => { input.products[0].units = ['kg', 'constructor'] },
    input => { input.retailReports[0].prices[0].id = 'item-unlisted' },
    input => { input.retailReports[0].prices[0].unit = 'litre' },
    input => { input.retailReports[0].prices.push({ ...PRICE, unit: 'piece' }) },
  ]) {
    const input = snapshot()
    mutate(input)
    assert.equal(validate(input), null, mutate.toString())
  }
})

test('v2 supports one thousand products and rejects excess catalogue entries and UTF-8 payload size', () => {
  const products = Array.from({ length: 1_000 }, (_, index) => ({
    ...PRODUCT, id: `item-fish-${index}`, bn: '\u09AE'.repeat(100), en: `Fish ${index}`, units: ['kg'],
  }))
  const prices = products.map(({ id }) => ({ ...PRICE, id }))
  assert.equal(validate(snapshot({ products, retailReports: [report({ prices })] })).retailReports[0].prices.length, 1_000)
  assert.equal(validate(snapshot({ products: [...products, PRODUCT] })), null)
  const categories = Array.from({ length: 129 }, (_, index) => ({ ...CATEGORY, id: `category-${index}` }))
  assert.equal(validate(snapshot({ categories, products: [], retailReports: [] })), null)
  const oversized = snapshot({
    products,
    retailReports: Array.from({ length: 10 }, (_, index) => report({
      observedOn: dhakaDay(Date.UTC(2026, 11, 3 - index)), observedAt: undefined, prices,
    })),
  })
  const raw = JSON.stringify(oversized)
  assert.ok(raw.length < MAX_FEED_SIZE && Buffer.byteLength(raw) > MAX_FEED_SIZE)
  assert.equal(validate(oversized), null)
})

test('v2 requires an explicit publisher origin for external reports and images and never relaxes BAJUS', () => {
  for (const endpoint of [null, BUNDLED_MARKET_FEED, 'http://publisher.example.test/feed.json', 'https://other.test/feed.json']) {
    assert.equal(validate(snapshot(), endpoint), null)
  }
  for (const endpoint of ['https://localhost/feed.json', 'https://127.0.0.1/feed.json', 'https://router.local/feed.json', `${ENDPOINT}#`]) {
    assert.equal(marketEndpoint(endpoint), null)
  }
  assert.equal(isDamSource(DAM_REPORT_URL), true)
  assert.equal(isDamSource(SOURCE), false)
  assert.equal(isDamSource(`${DAM_REPORT_URL}/../elsewhere`), false)
  assert.equal(isDamSource('https://market.dam.gov.bd:8443/report'), false)
  for (const url of [
    'https://foreign.test/report', 'https://sub.publisher.example.test/report', 'https://publisher.example.test:8443/report',
    ORIGIN.replace('https://', 'https://user:pass@') + '/report', ORIGIN.replace('https://', 'https://@') + '/report',
    `${ORIGIN}/reports/../elsewhere`, `${ORIGIN}/reports/%2e%2e/elsewhere`, `${ORIGIN}/reports%2Felsewhere`, `${ORIGIN}/reports/%252e%252e/elsewhere`,
    `${ORIGIN}/reports\\file`, `${ORIGIN}//reports/file`,
  ]) {
    assert.equal(validate(snapshot({ retailReports: [report({ sourceUrl: url })] })), null, url)
  }
  for (const imageUrl of [
    '//foreign.test/asset.png', '/some-other-directory/grocery.png', '/market-images/../logo.png', '/market-images/%2e%2e/logo.png',
    '/market-images/a.svg', '/market-images/a.jpg?', 'data:image/png;base64,AA==', `${ORIGIN}/images/fish.jpg?token=tracking`,
    `${ORIGIN}/images/fish.webp#x`, `${ORIGIN}/../fish.png`, 'https://foreign.test/fish.png', 'https://publisher.example.test:8443/fish.png',
  ]) {
    assert.equal(validate(snapshot({ products: [{ ...PRODUCT, imageUrl }] })), null, imageUrl)
  }
  const bundled = snapshot({
    products: [{ ...PRODUCT, imageUrl: '/market-images/fish.webp' }],
    retailReports: [report({ sourceUrl: DAM_REPORT_URL })],
    metals: { effectiveOn: null, verifiedAt: PUBLISHED_AT, sourceUrl: BAJUS_PRICE_URL, prices: [{ id: 'gold-22', paisaPerGram: 500 }] },
  })
  assert.ok(validate(bundled, BUNDLED_MARKET_FEED))
  bundled.products[0].imageUrl = `${ORIGIN}/images/fish.webp`
  assert.equal(validate(bundled, BUNDLED_MARKET_FEED), null)
  bundled.metals.sourceUrl = SOURCE
  assert.equal(validate(bundled), null)
  bundled.metals.sourceUrl = 'https://www.bajus.org/storage/Gold%20Price/rates.pdf'
  assert.ok(validate(bundled))
})

test('v2 observation instants require strict UTC, a coherent Dhaka day and no future or duplicate instant', () => {
  for (const observedAt of [
    null, '2026-12-03T02:00:01Z', '2026-12-02T17:59:59Z', '2026-12-02T18:15:00+00:00', '2026-12-02T18:15:00',
    '2026-12-02T18:15:00.25Z', '2026-12-02T24:00:00Z', '2026-02-31T12:00:00Z',
  ]) {
    assert.equal(validate(snapshot({ retailReports: [report({ observedAt })] })), null, String(observedAt))
  }
  assert.equal(validate(snapshot({ retailReports: [report(), report({ observedAt: '2026-12-02T18:15:00.000Z' })] })), null)
  assert.equal(validate(snapshot({ retailReports: [report({ observedAt: undefined }), report({ observedAt: undefined })] })), null)
})

test('comparisons pick the closest strictly earlier match by market, product, unit and publisher across snapshots', () => {
  const otherMarket = { ...MARKET, id: 'other-market' }
  const current = report({ observedAt: '2026-12-03T01:40:00Z' })
  const incompatible = [
    report({ observedAt: '2026-12-03T01:50:00Z' }),
    report({ marketId: otherMarket.id, observedAt: '2026-12-03T01:39:00Z' }),
    report({ observedAt: '2026-12-03T01:38:00Z', prices: [{ ...PRICE, unit: 'piece' }] }),
    report({ observedAt: '2026-12-03T01:37:00Z', prices: [{ ...PRICE, id: 'potato' }] }),
    report({ sourceUrl: DAM_REPORT_URL, observedAt: '2026-12-03T01:36:00Z' }),
    report({ observedAt: undefined }),
  ]
  const priorSameDay = report({ sourceUrl: `${ORIGIN}/reports/morning.pdf`, observedAt: '2026-12-03T01:30:00Z', prices: [{ ...PRICE, lowPaisa: 32_000 }] })
  const weekWrong = report({ observedOn: '2026-11-26', observedAt: '2026-11-26T01:00:00Z', sourceUrl: DAM_REPORT_URL })
  const week = report({ observedOn: '2026-11-26', observedAt: undefined })
  const month = report({ observedOn: '2026-11-03', observedAt: undefined, prices: [{ ...PRICE, unit: 'piece' }] })
  const feed = validate(snapshot({ markets: [MARKET, otherMarket], retailReports: [...incompatible, current, report(), weekWrong, week, month] }))
  const previousFeed = validate(snapshot({ publishedAt: '2026-12-03T01:35:00Z', retailReports: [priorSameDay] }))
  const onlyIncompatible = validate(snapshot({ markets: [MARKET, otherMarket], retailReports: [current, ...incompatible] }))
  assert.ok(feed && previousFeed && onlyIncompatible)
  assert.equal(previousRetailComparison(feed, current, PRICE).report.observedAt, '2026-12-02T18:15:00Z')
  assert.deepEqual(previousRetailComparison(feed, current, PRICE, previousFeed), { report: priorSameDay, price: priorSameDay.prices[0] })
  assert.equal(previousRetailComparison(onlyIncompatible, current, PRICE, onlyIncompatible), null)
  assert.equal(previousRetailComparison(onlyIncompatible, { ...current, observedAt: undefined }, PRICE, previousFeed), null)
  assert.equal(retailComparison(feed, current, PRICE, 7).report.observedAt, undefined)
  assert.equal(retailComparison(feed, current, PRICE, 30), null)
})

test('storage revalidates publisher authorization for cache and fresh responses and retains the newest release', async t => {
  t.after(() => localStorage.removeItem(MARKET_CACHE_KEY))
  const release = Date.now() - 60_000
  const observed = release - 5_000
  const publishedAt = new Date(release).toISOString()
  const current = snapshot({ publishedAt, retailReports: [report({ observedOn: dhakaDay(observed), observedAt: new Date(observed).toISOString() })] })
  let response = current
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, ENDPOINT)
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    return new Response(JSON.stringify(response))
  })
  const load = () => loadMarketFeed(new AbortController().signal, ENDPOINT)
  assert.equal((await load()).state, 'ready')
  assert.equal(readCachedMarketFeed(ENDPOINT).publishedAt, publishedAt)
  const saved = localStorage.getItem(MARKET_CACHE_KEY)
  const old = new Date(release - 1000).toISOString()
  for (const invalid of [
    { ...current, publishedAt: old, retailReports: [] },
    { version: 1, publishedAt: old, markets: [], retailReports: [], metals: null },
    { ...current, retailReports: [{ ...current.retailReports[0], sourceUrl: 'https://foreign.test/report' }] },
    { ...current, unused: '\u09AE'.repeat(Math.floor(MAX_FEED_SIZE / 3)) },
  ]) {
    response = invalid
    assert.equal((await load()).state, 'saved')
    assert.equal(localStorage.getItem(MARKET_CACHE_KEY), saved)
  }
  assert.equal(readCachedMarketFeed('https://other.test/feed.json'), null)
  localStorage.setItem(MARKET_CACHE_KEY, JSON.stringify({ endpoint: 'https://other.test/feed.json', feed: current }))
  assert.equal(readCachedMarketFeed('https://other.test/feed.json'), null)
  localStorage.setItem(MARKET_CACHE_KEY, saved)
  response = snapshot({ publishedAt: new Date(release + 1000).toISOString(), markets: [], retailReports: [], categories: [], products: [] })
  assert.equal((await load()).state, 'ready')
  assert.equal(readCachedMarketFeed(ENDPOINT).retailReports.length, 0)
})

test('preferences and basket keep a missing product and its local unit without borrowing another item\'s price', t => {
  t.after(() => localStorage.removeItem(MARKET_PREFS_KEY))
  const entry = { quantity: '2', unit: 'kg', shopPrice: '' }
  const preferences = { version: 1, marketId: MARKET.id, favorites: [PRODUCT.id], basket: { [PRODUCT.id]: entry, potato: entry } }
  const untrusted = { ...preferences, favorites: [...preferences.favorites, '__proto__', 'item-BAD'], basket: {
    ...preferences.basket, ['__proto__']: entry, constructor: entry, 'item-bad-unit': { ...entry, unit: 'constructor' },
  } }
  assert.equal(saveMarketPreferences(untrusted), true)
  const saved = readMarketPreferences()
  assert.deepEqual(saved, preferences)
  const otherPrice = { ...PRICE, id: 'potato' }
  const estimate = estimateBasket(saved.basket, [otherPrice])
  assert.equal(estimate.priced, 1)
  assert.equal(estimate.lines.find(line => line.id === PRODUCT.id).status, 'missing')
  assert.equal(estimateBasket(saved.basket, [{ ...PRICE, unit: 'piece' }]).priced, 0)
  assert.equal(estimateBasket(saved.basket, [PRICE]).lowPaisa, 70_000)
  const props = { lang: 'en', basket: saved.basket, report: null, previous: false, onChange() {}, onBrowse() {} }
  const absent = renderToStaticMarkup(MarketBasket(props))
  assert.match(absent, /aria-label="Remove: item-river-fish"/)
  assert.match(absent, /<option value="kg" selected="">kg<\/option>/)
  const present = renderToStaticMarkup(MarketBasket({ ...props, catalog: [PRODUCT] }))
  assert.match(present, /aria-label="Remove: River fish"/)
  assert.match(present, /<h3>Potatoes<\/h3>/)
  assert.match(present, /<option value="piece">piece<\/option>/)
})
