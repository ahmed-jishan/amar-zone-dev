const assert = require('node:assert/strict')
const test = require('node:test')
const { RETAIL_CSV_HEADER, parseRetailCsv } = require('../services/market-provider/retail-input.cjs')
const { MAX_FEED_SIZE, validateMarketFeed } = require('../src/features/market/feed.ts')

const HEADER = 'market_id,market_name_bn,market_name_en,district_bn,district_en,kind,observed_on,observed_at,source_url,product_id,unit,low_bdt,high_bdt'
const SOURCE = 'https://publisher.example.test/reports/sample.csv'
const TIME = '2026-12-02T18:15:00Z'
const SAMPLE = {
  market_id: 'sample-market',
  market_name_bn: '\u09a8\u09ae\u09c1\u09a8\u09be \u09ac\u09be\u099c\u09be\u09b0',
  market_name_en: 'Sample, "North" Market',
  district_bn: '\u09a2\u09be\u0995\u09be',
  district_en: 'Dhaka',
  kind: 'retail',
  observed_on: '2026-12-03',
  observed_at: '',
  source_url: SOURCE,
  product_id: 'potato',
  unit: 'kg',
  low_bdt: '45',
  high_bdt: '48',
}

function row(fields) {
  const values = { ...SAMPLE, ...fields }
  return HEADER.split(',').map(column => {
    const value = values[column]
    return /[,"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  }).join(',')
}

const csv = (...rows) => [HEADER, ...rows].join('\n')

test('operator CSV preserves bilingual labels and groups exact instants without inventing times', () => {
  assert.equal(RETAIL_CSV_HEADER, HEADER)
  const input = '\ufeff' + [
    HEADER,
    row({ observed_at: TIME, low_bdt: '\u09ea\u09eb.\u09eb\u09e6', high_bdt: '48.9' }),
    row({ product_id: 'soybean-oil', unit: 'litre', low_bdt: '0.01', high_bdt: '0.01' }),
    row({ observed_at: '2026-12-02T18:15:00.000Z', product_id: 'farm-eggs-red', unit: 'four' }),
    row({ observed_at: '2026-12-03T01:35:00.125Z', source_url: `${SOURCE}?revision=2` }),
    '',
  ].join('\r\n')
  const report = { kind: 'retail', marketId: SAMPLE.market_id, observedOn: SAMPLE.observed_on, sourceUrl: SOURCE }
  assert.deepEqual(parseRetailCsv(input), {
    version: 2,
    markets: [{ id: SAMPLE.market_id, nameBn: SAMPLE.market_name_bn, nameEn: SAMPLE.market_name_en,
      districtBn: SAMPLE.district_bn, districtEn: SAMPLE.district_en }],
    retailReports: [
      { ...report, observedAt: TIME, prices: [
        { id: 'potato', unit: 'kg', lowPaisa: 4550, highPaisa: 4890 },
        { id: 'farm-eggs-red', unit: 'four', lowPaisa: 4500, highPaisa: 4800 },
      ] },
      { ...report, prices: [{ id: 'soybean-oil', unit: 'litre', lowPaisa: 1, highPaisa: 1 }] },
      { ...report, observedAt: '2026-12-03T01:35:00.125Z', sourceUrl: `${SOURCE}?revision=2`,
        prices: [{ id: 'potato', unit: 'kg', lowPaisa: 4500, highPaisa: 4800 }] },
    ],
    categories: [], products: [], metals: null,
  })
})

test('malformed quoting, widths, headers and blank records are not repaired or skipped', () => {
  const good = row()
  assert.throws(() => parseRetailCsv(HEADER.replace('low_bdt,high_bdt', 'high_bdt,low_bdt') + '\n' + good), /CSV row 1: expected header/)
  assert.throws(() => parseRetailCsv(csv()), /CSV row 2: expected at least one/)
  assert.throws(() => parseRetailCsv(`${HEADER}\r${good}`), /CSV row 1: expected LF after CR/)
  for (const [bad, diagnostic] of [
    [good.replace('sample-market', 'sample-"market"'), /unexpected quote in market_id/],
    [good.replace('sample-market', '"sample-market" '), /after closing quote in market_id/],
    ['"unterminated', /unterminated quoted field \(market_id\)/],
    [good.slice(0, good.lastIndexOf(',')), /expected 13 fields, found 12/],
    [`${good},`, /expected 13 fields, found extra fields/],
    [row({ market_name_en: 'first\r\nsecond' }), /market_name_en.*control characters/],
  ]) {
    assert.throws(() => parseRetailCsv(csv(good, bad)), error => error.message.startsWith('CSV row 3:') && diagnostic.test(error.message))
  }
  assert.throws(() => parseRetailCsv(csv(good, '', good)), /CSV row 3: expected 13 fields, found 1/)
})

test('requires an exact positive BDT range and neither substitutes nor rounds missing or invalid values', () => {
  for (const input of ['', '0', '0.00', 'N/A', '\u09f345', 'BDT 45', '1,200', '1e2', '-1', '+1', '1.000', ' 45', '45\n', '10000000.01', '9007199254740993']) {
    assert.throws(() => parseRetailCsv(csv(row({ low_bdt: input }))), /CSV row 2: low_bdt/, JSON.stringify(input))
  }
  assert.throws(() => parseRetailCsv(csv(row({ high_bdt: '' }))), /CSV row 2: high_bdt/)
  assert.throws(() => parseRetailCsv(csv(row({ low_bdt: '48.01', high_bdt: '48' }))), /CSV row 2: low_bdt must not exceed high_bdt/)
  const [report] = parseRetailCsv(csv(row({ high_bdt: '10000000.00' }))).retailReports
  assert.equal(report.prices[0].highPaisa, 1_000_000_000)
})

test('requires explicit retail, exact built-in products and units, and valid Bangladesh observation dates', () => {
  for (const [field, value] of [
    ['kind', 'wholesale'], ['kind', ''], ['product_id', 'item-river-fish'], ['product_id', 'constructor'],
    ['unit', 'litre'], ['unit', 'KG'], ['market_id', 'constructor'], ['district_bn', ' '],
    ['observed_on', '2026-02-29'], ['observed_on', '2026-12-3'], ['observed_on', '2026-12-03 '],
    ['observed_at', '2026-12-02T17:59:59Z'], ['observed_at', '2026-12-02T18:15:00+00:00'],
    ['observed_at', '2026-12-02T24:00:00Z'], ['observed_at', '2026-12-02T18:15:00.12Z'], ['observed_at', ' '],
  ]) {
    assert.throws(() => parseRetailCsv(csv(row({ [field]: value }))), new RegExp(`CSV row 2: ${field}`), JSON.stringify(value))
  }
})

test('rejects duplicate products and conflicting labels or sources, including equivalent UTC spellings', () => {
  const first = row({ observed_at: TIME, product_id: 'farm-eggs-red', unit: 'piece' })
  assert.throws(() => parseRetailCsv(csv(first, row({
    observed_at: '2026-12-02T18:15:00.000Z', product_id: 'farm-eggs-red', unit: 'dozen',
  }))), /CSV row 3: duplicate product_id farm-eggs-red/)
  assert.throws(() => parseRetailCsv(csv(first, row({ observed_at: TIME, source_url: `${SOURCE}?other` }))), /CSV row 3: conflicting source_url/)
  assert.throws(() => parseRetailCsv(csv(first, row({ observed_on: '2026-12-04', district_en: 'Different district' }))), /CSV row 3: conflicting market labels/)
})

test('bounds UTF-8 input bytes and the shared market and observation counts', () => {
  const oversized = '\u09a2'.repeat(Math.ceil(MAX_FEED_SIZE / 3))
  assert.throws(() => parseRetailCsv(csv(row({ market_name_bn: oversized }))), /exceeds the 1 MiB UTF-8 limit/)
  const markets = Array.from({ length: 33 }, (_, i) => row({ market_id: `market-${i}` }))
  assert.equal(parseRetailCsv(csv(...markets.slice(0, -1))).markets.length, 32)
  assert.throws(() => parseRetailCsv(csv(...markets)), /CSV row 34: at most 32 markets/)
  const reports = Array.from({ length: 257 }, (_, i) => row({ observed_on: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10) }))
  assert.equal(parseRetailCsv(csv(...reports.slice(0, -1))).retailReports.length, 256)
  assert.throws(() => parseRetailCsv(csv(...reports)), /CSV row 258: at most 256 retail observations/)
})

test('source links remain raw for the caller to validate publication, path safety and publisher origin', () => {
  const publishedAt = '2026-12-03T06:00:00Z'
  const endpoint = 'https://publisher.example.test/market-prices.json'
  const now = Date.parse(publishedAt)
  const snapshot = parseRetailCsv(csv(row()))
  assert.equal(validateMarketFeed(snapshot, now, endpoint), null)
  assert.ok(validateMarketFeed({ ...snapshot, publishedAt }, now, endpoint))
  assert.equal(validateMarketFeed({ ...snapshot, publishedAt }, now, 'https://different.example.test/market-prices.json'), null)

  const uncheckedPath = 'https://publisher.example.test/reports/../sample.csv'
  const unvalidated = parseRetailCsv(csv(row({ source_url: uncheckedPath })))
  assert.equal(unvalidated.retailReports[0].sourceUrl, uncheckedPath)
  assert.equal(validateMarketFeed({ ...unvalidated, publishedAt }, now, endpoint), null)
  for (const source_url of ['', 'http://publisher.example.test/report', 'https://@publisher.example.test/report', 'https:///report']) {
    assert.throws(() => parseRetailCsv(csv(row({ source_url }))), /CSV row 2: source_url/)
  }
})
