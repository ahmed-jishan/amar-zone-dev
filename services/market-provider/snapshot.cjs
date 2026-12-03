const { isRecord, MAX_FEED_SIZE, publicMarketFeedUrl, validateMarketFeed } = require('../../src/features/market/feed')

const EMPTY_SNAPSHOT = { version: 2, publishedAt: null, markets: [], retailReports: [], metals: null, categories: [], products: [] }
const DAY_MS = 86_400_000
const byId = (a, b) => a.id.localeCompare(b.id)
const instant = report => report.observedAt ? new Date(report.observedAt).toISOString() : ''
const observationKey = report => JSON.stringify([report.marketId, report.observedOn, instant(report)])
const identity = snapshot => JSON.stringify({ ...snapshot, publishedAt: null })

function publisherEndpoint(origin) {
  const url = publicMarketFeedUrl(origin)
  if (!url || url.href !== `${url.origin}/` || url.port) throw new Error('Set a public HTTPS origin with no path, query, or custom port.')
  return `${url.origin}/market-prices.json`
}

function verifiedSnapshot(input, now, endpoint) {
  if (!Number.isFinite(now)) throw new Error('The snapshot clock is invalid.')
  if (!isRecord(input) || input.version !== 2) throw new Error('A version 2 Market snapshot is required.')
  const checked = validateMarketFeed(input, now, endpoint)
  if (!checked || checked.version !== 2) {
    throw new Error('The snapshot failed Market validation. Check market IDs, dates, prices, approved source URLs, units, and feed limits.')
  }
  if (checked.retailReports.some(report => !report.prices.length)) throw new Error('A retail report cannot be empty. Remove withdrawn reports in a full JSON snapshot instead.')
  const result = {
    ...checked,
    markets: checked.markets.sort(byId),
    categories: checked.categories.sort(byId),
    products: checked.products.sort(byId),
    retailReports: checked.retailReports.map(report => ({
      ...report,
      ...(report.observedAt ? { observedAt: instant(report) } : {}),
      prices: report.prices.sort(byId),
    })).sort((a, b) => b.observedOn.localeCompare(a.observedOn) || instant(b).localeCompare(instant(a)) || a.marketId.localeCompare(b.marketId)),
    metals: checked.metals && { ...checked.metals, prices: checked.metals.prices.sort(byId) },
  }
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_FEED_SIZE) throw new Error('The normalized snapshot exceeds the 1 MiB APK limit.')
  return result
}

function historyStart(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 30 * DAY_MS).toISOString().slice(0, 10)
}

function mergeRetailCsv(current, batch) {
  const markets = new Map(current.markets.map(market => [market.id, market]))
  const reports = new Map(current.retailReports.map(report => [observationKey(report), report]))
  const affected = new Set(batch.markets.map(market => market.id))
  const latestDays = new Map()
  for (const market of batch.markets) {
    const previous = markets.get(market.id)
    if (previous && JSON.stringify(previous) !== JSON.stringify(market)) throw new Error(`Market ${market.id} changed labels. Use a full JSON snapshot to review this change.`)
    markets.set(market.id, market)
  }
  for (const report of [...current.retailReports, ...batch.retailReports]) {
    if (affected.has(report.marketId) && report.observedOn > (latestDays.get(report.marketId) || '')) latestDays.set(report.marketId, report.observedOn)
  }
  const cutoffs = new Map([...latestDays].map(([id, day]) => [id, historyStart(day)]))
  for (const report of batch.retailReports) {
    if (report.observedOn < cutoffs.get(report.marketId)) throw new Error(`Observation ${report.marketId} ${report.observedOn} is outside its public 31-day history. Use a full JSON snapshot for a deliberate history change.`)
    const key = observationKey(report)
    const previous = reports.get(key)
    if (previous && previous.sourceUrl !== report.sourceUrl) throw new Error(`Observation ${report.marketId} ${report.observedOn} has a different source. Review a full JSON snapshot instead.`)
    const prices = new Map((previous?.prices || []).map(row => [row.id, row]))
    for (const row of report.prices) {
      if (prices.has(row.id) && prices.get(row.id).unit !== row.unit) throw new Error(`Unit changed for ${row.id} in the same observation. Review a full JSON snapshot instead.`)
      prices.set(row.id, row)
    }
    reports.set(key, { ...report, prices: [...prices.values()] })
  }
  return { ...current, publishedAt: batch.publishedAt, markets: [...markets.values()], retailReports: [...reports.values()].filter(report => !cutoffs.has(report.marketId) || report.observedOn >= cutoffs.get(report.marketId)) }
}

function stageSnapshot(current, input, mode, now, endpoint) {
  if (mode !== 'csv' && mode !== 'snapshot') throw new Error('Use retail CSV or a full JSON snapshot.')
  if (!isRecord(input) || input.version !== 2) throw new Error('A version 2 Market snapshot is required.')
  const batch = verifiedSnapshot({ ...input, publishedAt: new Date(now).toISOString() }, now, endpoint)
  if (mode === 'csv' && (batch.categories.length || batch.products.length || batch.metals || !batch.retailReports.length || batch.retailReports.some(report => !report.prices.length))) {
    throw new Error('CSV staging requires built-in retail product observations only.')
  }
  const candidate = mode === 'csv' ? verifiedSnapshot(mergeRetailCsv(current, batch), now, endpoint) : batch
  if (identity(candidate) === identity(current)) throw new Error('No published data would change.')
  return candidate
}

function describeChanges(previous, next) {
  const priceRows = snapshot => snapshot.retailReports.flatMap(({ prices, ...report }) => prices.map(price => ({ ...report, ...price })))
  const reports = snapshot => snapshot.retailReports.map(({ prices, ...report }) => ({ ...report, priceCount: prices.length }))
  const changeList = (before, after, key) => {
    const current = new Map(before.map(item => [key(item), item]))
    const proposed = new Map(after.map(item => [key(item), item]))
    return {
      added: after.filter(item => !current.has(key(item))),
      changed: after.flatMap(item => current.has(key(item)) && JSON.stringify(current.get(key(item))) !== JSON.stringify(item) ? [{ before: current.get(key(item)), after: item }] : []),
      removed: before.filter(item => !proposed.has(key(item))),
    }
  }
  const priceKey = row => JSON.stringify([observationKey(row), row.id])
  return {
    markets: changeList(previous.markets, next.markets, row => row.id),
    categories: changeList(previous.categories, next.categories, row => row.id),
    products: changeList(previous.products, next.products, row => row.id),
    retailReports: changeList(reports(previous), reports(next), observationKey),
    retailPrices: changeList(priceRows(previous), priceRows(next), priceKey),
    metals: JSON.stringify(previous.metals) === JSON.stringify(next.metals) ? null : { before: previous.metals, after: next.metals },
  }
}

function snapshotSummary(snapshot) {
  return {
    markets: snapshot.markets.length,
    retailReports: snapshot.retailReports.length,
    retailPrices: snapshot.retailReports.reduce((sum, report) => sum + report.prices.length, 0),
    metalPrices: snapshot.metals?.prices.length || 0,
    newestBangladeshObservation: snapshot.retailReports[0]?.observedOn ?? null,
  }
}

module.exports = { EMPTY_SNAPSHOT, publisherEndpoint, verifiedSnapshot, stageSnapshot, describeChanges, snapshotSummary }
