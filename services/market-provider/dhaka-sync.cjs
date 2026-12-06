const { createHash } = require('node:crypto')
const { dhakaDay } = require('../../src/features/market/catalog')
const { isDamSource } = require('../../src/features/market/feed')
const { DAM_URL, DHAKA_MARKET, parseDhakaRetailBulletin } = require('./dhaka-bulletin.cjs')
const { EMPTY_SNAPSHOT, verifiedSnapshot } = require('./snapshot.cjs')

const MAX_PAGE_BYTES = 1024 * 1024
const HISTORY_DAYS = 30
const REQUIRED_BASELINE_DAYS = 7

async function fetchDhakaBulletin({ request = fetch, clock = Date.now } = {}) {
  const response = await request(DAM_URL, {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { Accept: 'text/html' },
  })
  function rejectResponse(message) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error(message)
  }
  if (response.status !== 200 || (response.url && response.url !== DAM_URL)) rejectResponse(`The official DAM bulletin could not be retrieved (HTTP ${response.status}).`)
  if (!/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || '') || !response.body) rejectResponse('The DAM response was not an HTML bulletin.')
  if (Number(response.headers.get('content-length')) > MAX_PAGE_BYTES) rejectResponse('The DAM page exceeds the 1 MiB download limit.')
  const chunks = []
  let total = 0
  const reader = response.body.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_PAGE_BYTES) {
        void reader.cancel().catch(() => undefined)
        throw new Error('The DAM page exceeds the 1 MiB download limit.')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = Buffer.concat(chunks, total)
  const fetchedAt = clock()
  const parsed = parseDhakaRetailBulletin(new TextDecoder('utf-8', { fatal: true }).decode(bytes), fetchedAt)
  return { ...parsed, fetchedAt: new Date(fetchedAt).toISOString(), sourceSha256: createHash('sha256').update(bytes).digest('hex') }
}

function dhakaResult(bulletin, now = Date.now()) {
  const today = dhakaDay(now)
  return {
    sourceUrl: DAM_URL, marketId: DHAKA_MARKET.id, today, observedOn: bulletin.observedOn,
    fetchedAt: bulletin.fetchedAt, sourceSha256: bulletin.sourceSha256,
    retailPrices: bulletin.snapshot.retailReports[0].prices.length, complete: bulletin.complete, skippedLabels: bulletin.skippedLabels,
  }
}

function historyStart(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10)
}

function mergeCatalog(current, additions, label) {
  const all = new Map(current.map(item => [item.id, item]))
  for (const item of additions) {
    const previous = all.get(item.id)
    if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw new Error(`The existing ${label} ${item.id} conflicts with the collector configuration. Review a full snapshot manually.`)
    all.set(item.id, item)
  }
  return [...all.values()]
}

function mergeDhaka(current, incoming) {
  const report = incoming.retailReports[0]
  if (current.markets.some(market => market.id !== DHAKA_MARKET.id)
    || current.retailReports.some(row => row.marketId !== DHAKA_MARKET.id || !isDamSource(row.sourceUrl))) {
    throw new Error('Daily collection only updates a Dhaka Metropolitan DAM feed. Review a separate or replacement snapshot for other market data.')
  }
  if (current.retailReports.some(row => row.observedOn === report.observedOn && row.observedAt)) {
    throw new Error('A timed Dhaka observation already exists for this date. Review changes manually instead of replacing it with a date-only bulletin.')
  }
  return {
    ...current, publishedAt: incoming.publishedAt, markets: [DHAKA_MARKET],
    categories: mergeCatalog(current.categories, incoming.categories, 'category'),
    products: mergeCatalog(current.products, incoming.products, 'product'),
    retailReports: [report, ...current.retailReports.filter(row => row.observedOn !== report.observedOn && row.observedOn >= historyStart(report.observedOn))],
  }
}

function publicationChecks(current, next, bulletin) {
  const reasons = []
  if (!bulletin.complete || bulletin.skippedLabels.length) reasons.push('The bulletin does not match the complete supported product list.')
  if (current.retailReports.some(row => row.observedOn === next.observedOn)) reasons.push('A same-day correction requires manual review.')
  const incoming = new Map(next.prices.map(price => [price.id, price]))
  const comparable = current.retailReports.filter(report => report.sourceUrl === DAM_URL && report.observedOn < next.observedOn
    && report.observedOn >= historyStart(next.observedOn) && !report.observedAt && report.prices.length === incoming.size
    && report.prices.every(price => incoming.get(price.id)?.unit === price.unit))
  if (new Set(comparable.map(report => report.observedOn)).size < REQUIRED_BASELINE_DAYS) reasons.push(`At least ${REQUIRED_BASELINE_DAYS} complete dated DAM bulletins must be manually reviewed and published first.`)
  const previous = comparable[0]
  if (previous) {
    const outsized = (nextPrice, previousPrice) => Math.abs(nextPrice - previousPrice) * 2 > previousPrice
    const spikes = previous.prices.filter(row => {
      const price = incoming.get(row.id)
      return outsized(price.lowPaisa, row.lowPaisa) || outsized(price.highPaisa, row.highPaisa)
    })
    if (spikes.length) reasons.push(`A range endpoint changed by more than 50%: ${spikes.map(row => row.id).join(', ')}.`)
  }
  return reasons
}

function syncDhaka(provider, bulletin, { rightsRef, autoPublish = false, clock = Date.now }) {
  const now = clock()
  const info = dhakaResult(bulletin, now)
  if (info.observedOn !== info.today) return { ...info, state: 'stale', message: 'The source has not provided a bulletin for today. The published feed was not changed.' }
  const live = provider.readCurrent()
  const current = live ? verifiedSnapshot(JSON.parse(live.json), now, provider.endpoint) : EMPTY_SNAPSHOT
  const incoming = verifiedSnapshot({ ...bulletin.snapshot, publishedAt: new Date(now).toISOString() }, now, provider.endpoint)
  const latest = incoming.retailReports[0]
  if (incoming.markets.length !== 1 || incoming.markets[0].id !== DHAKA_MARKET.id || incoming.retailReports.length !== 1
    || latest.marketId !== DHAKA_MARKET.id || latest.sourceUrl !== DAM_URL || latest.observedOn !== info.observedOn || latest.observedAt || incoming.metals) {
    throw new Error('The collector requires one dated Dhaka Metropolitan retail bulletin from DAM.')
  }
  const candidate = verifiedSnapshot(mergeDhaka(current, incoming), now, provider.endpoint)
  const withoutReleaseTime = feed => JSON.stringify({ ...feed, publishedAt: null })
  if (withoutReleaseTime(candidate) === withoutReleaseTime(current)) return { ...info, state: 'unchanged' }

  const draft = provider.stage(candidate, 'snapshot', rightsRef, now, { expectedEtag: live?.etag ?? null, reuseDraft: true })
  const manual = reasons => ({ ...info, ...draft, state: 'staged', reviewRequired: true, ...(reasons.length ? { reasons } : {}) })
  if (!autoPublish) return manual([])
  const reasons = publicationChecks(current, latest, bulletin)
  if (reasons.length) return manual(reasons)
  const approval = provider.review(draft.draftId)
  const publishAt = clock()
  if (!approval.approvalToken || dhakaDay(publishAt) !== info.observedOn) return manual(['The date or published revision changed during collection. Review before publishing.'])
  const release = provider.publish(draft.draftId, approval.approvalToken, publishAt)
  return { ...info, ...release, state: 'published' }
}

module.exports = { fetchDhakaBulletin, dhakaResult, syncDhaka }
