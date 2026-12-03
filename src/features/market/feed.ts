import { dhakaDay, isMetal, isProduct, MAX_PRICE_PAISA, validUnit, type MetalId, type ProductId, type Unit } from './catalog'

export interface MarketLocation {
  id: string
  nameBn: string
  nameEn: string
  districtBn: string
  districtEn: string
}

export interface RetailPrice {
  id: ProductId
  unit: Unit
  lowPaisa: number
  highPaisa: number
}

export interface RetailReport {
  kind: 'retail'
  marketId: string
  observedOn: string
  sourceUrl: string
  prices: RetailPrice[]
}

export interface MetalBulletin {
  effectiveOn: string | null
  effectiveTime?: string
  verifiedAt: string
  sourceUrl: string
  prices: { id: MetalId; paisaPerGram: number }[]
}

export interface MarketFeed {
  version: 1
  publishedAt: string | null
  markets: MarketLocation[]
  retailReports: RetailReport[]
  metals: MetalBulletin | null
}

const DAY_MS = 86_400_000
const DAM_HOSTS = ['market.dam.gov.bd', 'dam.gov.bd', 'www.dam.gov.bd', 'dam.portal.gov.bd']
const BAJUS_HOSTS = ['www.bajus.org', 'bajus.org']

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export const validMarketId = (id: unknown): id is string => typeof id === 'string' && id.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
const validLabel = (label: unknown): label is string => typeof label === 'string' && label.trim().length > 0 && label.length <= 100 && !/[\u0000-\u001f\u007f]/.test(label)
const validPrice = (price: unknown): price is number => typeof price === 'number' && Number.isSafeInteger(price) && price > 0 && price <= MAX_PRICE_PAISA

function validDay(date: unknown): date is string {
  if (typeof date !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

function utcInstant(value: unknown): number | null {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== (value.includes('.') ? value : `${value.slice(0, -1)}.000Z`)) return null
  return date.getTime()
}

function officialUrl(value: unknown, hosts: string[]) {
  if (typeof value !== 'string' || value.length > 1024 || !value.startsWith('https://')) return null
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && hosts.includes(url.hostname) && !url.port && !url.username && !url.password) return url.href
  } catch { /* Invalid source link. */ }
  return null
}

export function validateMarketFeed(value: unknown, now = Date.now()): MarketFeed | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.markets) || value.markets.length > 32
    || !Array.isArray(value.retailReports) || value.retailReports.length > 256) return null

  const published = utcInstant(value.publishedAt)
  if (published === null) {
    if (value.publishedAt !== null || value.markets.length || value.retailReports.length || value.metals !== null) return null
    return { version: 1, publishedAt: null, markets: [], retailReports: [], metals: null }
  }
  if (published > now) return null
  const publishedDay = dhakaDay(published)
  const marketIds = new Set<string>()
  const markets: MarketLocation[] = []
  for (const row of value.markets) {
    if (!isRecord(row) || !validMarketId(row.id) || marketIds.has(row.id) || !validLabel(row.nameBn)
      || !validLabel(row.nameEn) || !validLabel(row.districtBn) || !validLabel(row.districtEn)) return null
    marketIds.add(row.id)
    markets.push({ id: row.id, nameBn: row.nameBn, nameEn: row.nameEn, districtBn: row.districtBn, districtEn: row.districtEn })
  }

  const reportKeys = new Set<string>()
  const retailReports: RetailReport[] = []
  for (const report of value.retailReports) {
    if (!isRecord(report) || report.kind !== 'retail' || typeof report.marketId !== 'string' || !marketIds.has(report.marketId)
      || !validDay(report.observedOn) || report.observedOn > publishedDay || !Array.isArray(report.prices) || report.prices.length > 32) return null
    const sourceUrl = officialUrl(report.sourceUrl, DAM_HOSTS)
    const key = `${report.marketId}:${report.observedOn}`
    if (!sourceUrl || reportKeys.has(key)) return null
    const seen = new Set<ProductId>()
    const prices: RetailPrice[] = []
    for (const row of report.prices) {
      if (!isRecord(row) || !isProduct(row.id) || seen.has(row.id) || !validUnit(row.id, row.unit)
        || !validPrice(row.lowPaisa) || !validPrice(row.highPaisa) || row.lowPaisa > row.highPaisa) return null
      seen.add(row.id)
      prices.push({ id: row.id, unit: row.unit, lowPaisa: row.lowPaisa, highPaisa: row.highPaisa })
    }
    reportKeys.add(key)
    retailReports.push({ kind: 'retail', marketId: report.marketId, observedOn: report.observedOn, sourceUrl, prices })
  }

  let metals: MetalBulletin | null = null
  if (value.metals !== null) {
    const notice = value.metals
    if (!isRecord(notice) || typeof notice.verifiedAt !== 'string' || !Array.isArray(notice.prices)
      || !notice.prices.length || notice.prices.length > 8) return null
    const sourceUrl = officialUrl(notice.sourceUrl, BAJUS_HOSTS)
    const verified = utcInstant(notice.verifiedAt)
    if (!sourceUrl || verified === null || verified > published) return null
    if (notice.effectiveOn !== null && (!validDay(notice.effectiveOn) || notice.effectiveOn > publishedDay)) return null
    if (notice.effectiveTime !== undefined && (notice.effectiveOn === null || typeof notice.effectiveTime !== 'string'
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(notice.effectiveTime)
      || Date.parse(`${notice.effectiveOn}T${notice.effectiveTime}:00+06:00`) > published)) return null
    const seen = new Set<MetalId>()
    const prices: MetalBulletin['prices'] = []
    for (const row of notice.prices) {
      if (!isRecord(row) || !isMetal(row.id) || seen.has(row.id) || !validPrice(row.paisaPerGram)) return null
      seen.add(row.id)
      prices.push({ id: row.id, paisaPerGram: row.paisaPerGram })
    }
    metals = { effectiveOn: notice.effectiveOn, effectiveTime: notice.effectiveTime, verifiedAt: notice.verifiedAt, sourceUrl, prices }
  }

  retailReports.sort((a, b) => b.observedOn.localeCompare(a.observedOn))
  return { version: 1, publishedAt: value.publishedAt as string, markets, retailReports, metals }
}

export function latestRetail(feed: MarketFeed | null, marketId: string | null) {
  return feed?.retailReports.find(report => report.marketId === marketId) ?? null
}

export function retailComparison(feed: MarketFeed | null, report: RetailReport, row: RetailPrice, days: 7 | 30) {
  const date = new Date(Date.parse(`${report.observedOn}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10)
  const previous = feed?.retailReports.find(entry => entry.marketId === report.marketId && entry.observedOn === date)
  const price = previous?.prices.find(entry => entry.id === row.id && entry.unit === row.unit)
  return previous && price ? { report: previous, price } : null
}

export const isOlderRetail = (report: RetailReport, now: number) => report.observedOn !== dhakaDay(now)
export const needsMetalReview = (notice: MetalBulletin, now: number) => now - Date.parse(notice.verifiedAt) > 2 * DAY_MS
