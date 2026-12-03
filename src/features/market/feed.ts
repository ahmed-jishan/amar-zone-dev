import {
  BUILT_IN_CATEGORIES, BUILT_IN_PRODUCTS, dhakaDay, isFeedProduct, isMetal, isProduct, isUnit, MAX_PRICE_PAISA,
  type CatalogProduct, type MarketCategory, type MetalId, type ProductId, type Unit,
} from './catalog'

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
  observedAt?: string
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

interface FeedSnapshot {
  publishedAt: string | null
  markets: MarketLocation[]
  retailReports: RetailReport[]
  metals: MetalBulletin | null
}

export type MarketFeed = FeedSnapshot & (
  | { version: 1 }
  | { version: 2; categories: MarketCategory[]; products: CatalogProduct[] }
)

export const MAX_FEED_SIZE = 1024 * 1024
const MAX_CATEGORIES = 128
const MAX_PRODUCTS = 1_000
const MAX_URL_LENGTH = 1024
const DAY_MS = 86_400_000
const DAM_HOSTS = ['market.dam.gov.bd', 'dam.gov.bd', 'www.dam.gov.bd', 'dam.portal.gov.bd']
const BAJUS_HOSTS = ['www.bajus.org', 'bajus.org']
const BITMAP_PATH = /^\/(?:[a-z0-9][a-z0-9._-]*\/)*[a-z0-9][a-z0-9._-]*\.(?:avif|jpe?g|png|webp)$/i

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export const validMarketId = (id: unknown): id is string => typeof id === 'string' && id.length <= 64
  && id !== 'constructor' && id !== 'prototype' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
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

function safeHttpsUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || /[\s\\\u0000-\u001f\u007f]/.test(value)) return null
  const parts = /^https:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(value)
  if (!parts || parts[1].includes('@')) return null
  try {
    // Check the raw path before URL parsing can normalize traversal or escaped separators.
    const path = parts[2] ?? '/'
    if (path.includes('//') || path.split('/').some(part => {
      const decoded = decodeURIComponent(part)
      return decoded === '.' || decoded === '..' || decoded.trim() !== decoded || /[\\/%?#\u0000-\u001f\u007f]/.test(decoded)
    })) return null
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password && url.href.length <= MAX_URL_LENGTH) return url
  } catch { /* Invalid source link. */ }
  return null
}

export function publicMarketFeedUrl(value: string | null | undefined) {
  const url = safeHttpsUrl(value)
  if (!url || value?.includes('#') || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/.test(url.hostname)
    || /(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa)$/.test(url.hostname)) return null
  return url
}

const isOfficialHost = (url: URL, hosts: string[]) => !url.port && hosts.includes(url.hostname)

export function isDamSource(value: string) {
  const url = safeHttpsUrl(value)
  return !!url && isOfficialHost(url, DAM_HOSTS)
}

function catalogImage(value: unknown, publisher: string | undefined) {
  if (typeof value !== 'string' || value.length > MAX_URL_LENGTH || /[?#]/.test(value)) return null
  if (value.startsWith('/market-images/') && BITMAP_PATH.test(value)) return value
  const url = publisher ? safeHttpsUrl(value) : null
  return url && url.origin === publisher && BITMAP_PATH.test(url.pathname) ? url.href : null
}

export function marketCatalog(feed: MarketFeed | null): { products: CatalogProduct[]; categories: MarketCategory[] } {
  return {
    products: [...BUILT_IN_PRODUCTS, ...(feed?.version === 2 ? feed.products : [])],
    categories: [...BUILT_IN_CATEGORIES, ...(feed?.version === 2 ? feed.categories : [])],
  }
}

function compareReportOrder(a: RetailReport, b: RetailReport) {
  // Prefer a known instant to date-only coverage on the same day without inferring a time.
  return b.observedOn.localeCompare(a.observedOn)
    || (b.observedAt ? Date.parse(b.observedAt) : 0) - (a.observedAt ? Date.parse(a.observedAt) : 0)
}

export function validateMarketFeed(value: unknown, now = Date.now(), endpoint?: string | null): MarketFeed | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.markets) || value.markets.length > 32
    || !Array.isArray(value.retailReports) || value.retailReports.length > 256) return null

  const categories: MarketCategory[] = []
  const products: CatalogProduct[] = []
  const byProduct = new Map(BUILT_IN_PRODUCTS.map(product => [product.id, product]))
  const publisher = value.version === 2 ? publicMarketFeedUrl(endpoint)?.origin : undefined
  if (value.version === 2) {
    if (!Array.isArray(value.categories) || value.categories.length > MAX_CATEGORIES
      || !Array.isArray(value.products) || value.products.length > MAX_PRODUCTS) return null
    const categoryIds = new Set<string>(BUILT_IN_CATEGORIES.map(category => category.id))
    for (const category of value.categories) {
      if (!isRecord(category) || !validMarketId(category.id) || categoryIds.has(category.id)
        || !validLabel(category.bn) || !validLabel(category.en)) return null
      categoryIds.add(category.id)
      categories.push({ id: category.id, bn: category.bn, en: category.en })
    }
    for (const product of value.products) {
      if (!isRecord(product) || !isFeedProduct(product.id) || byProduct.has(product.id)
        || !validLabel(product.bn) || !validLabel(product.en) || typeof product.categoryId !== 'string' || !categoryIds.has(product.categoryId)
        || !Array.isArray(product.units) || !product.units.length) return null
      const units = new Set<Unit>()
      for (const unit of product.units) {
        if (!isUnit(unit) || units.has(unit)) return null
        units.add(unit)
      }
      const imageUrl = catalogImage(product.imageUrl, publisher)
      if (product.imageUrl !== undefined && !imageUrl) return null
      const catalogProduct = { id: product.id, bn: product.bn, en: product.en, categoryId: product.categoryId, units: [...units], ...(imageUrl ? { imageUrl } : {}) }
      byProduct.set(product.id, catalogProduct)
      products.push(catalogProduct)
    }
  }

  const published = utcInstant(value.publishedAt)
  if (published === null) {
    if (value.publishedAt !== null || value.markets.length || value.retailReports.length || value.metals !== null || categories.length || products.length) return null
    const empty = { publishedAt: null, markets: [], retailReports: [], metals: null }
    return value.version === 1 ? { version: 1, ...empty } : { version: 2, ...empty, categories, products }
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
      || !validDay(report.observedOn) || report.observedOn > publishedDay || !Array.isArray(report.prices)
      || report.prices.length > (value.version === 1 ? 32 : byProduct.size)) return null
    const observedAt = value.version === 2 ? report.observedAt : undefined
    const observed = utcInstant(observedAt)
    if (observedAt !== undefined && (observed === null || observed > published || dhakaDay(observed) !== report.observedOn)) return null
    const source = safeHttpsUrl(report.sourceUrl)
    const key = `${report.marketId}:${report.observedOn}:${observed ?? ''}`
    if (!source || (!isOfficialHost(source, DAM_HOSTS) && source.origin !== publisher) || reportKeys.has(key)) return null
    const seen = new Set<ProductId>()
    const prices: RetailPrice[] = []
    for (const row of report.prices) {
      if (!isRecord(row) || !isProduct(row.id) || seen.has(row.id) || !isUnit(row.unit) || !byProduct.get(row.id)?.units.includes(row.unit)
        || !validPrice(row.lowPaisa) || !validPrice(row.highPaisa) || row.lowPaisa > row.highPaisa) return null
      seen.add(row.id)
      prices.push({ id: row.id, unit: row.unit, lowPaisa: row.lowPaisa, highPaisa: row.highPaisa })
    }
    reportKeys.add(key)
    retailReports.push({ kind: 'retail', marketId: report.marketId, observedOn: report.observedOn, sourceUrl: source.href, prices,
      ...(typeof observedAt === 'string' ? { observedAt } : {}) })
  }

  let metals: MetalBulletin | null = null
  if (value.metals !== null) {
    const notice = value.metals
    if (!isRecord(notice) || typeof notice.verifiedAt !== 'string' || !Array.isArray(notice.prices)
      || !notice.prices.length || notice.prices.length > 8) return null
    const source = safeHttpsUrl(notice.sourceUrl)
    const verified = utcInstant(notice.verifiedAt)
    if (!source || !isOfficialHost(source, BAJUS_HOSTS) || verified === null || verified > published) return null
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
    metals = { effectiveOn: notice.effectiveOn, effectiveTime: notice.effectiveTime, verifiedAt: notice.verifiedAt, sourceUrl: source.href, prices }
  }

  retailReports.sort(compareReportOrder)
  const fields = { publishedAt: value.publishedAt as string, markets, retailReports, metals }
  const feed: MarketFeed = value.version === 1 ? { version: 1, ...fields } : { version: 2, ...fields, categories, products }
  return new TextEncoder().encode(JSON.stringify(feed)).byteLength <= MAX_FEED_SIZE ? feed : null
}

export function latestRetail(feed: MarketFeed | null, marketId: string | null) {
  return feed?.retailReports.find(report => report.marketId === marketId) ?? null
}

export function retailComparison(feed: MarketFeed | null, report: RetailReport, row: RetailPrice, days: 7 | 30) {
  const date = new Date(Date.parse(`${report.observedOn}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10)
  const origin = feed?.version === 2 ? new URL(report.sourceUrl).origin : null
  for (const previous of feed?.retailReports ?? []) {
    if (previous.marketId !== report.marketId || previous.observedOn !== date || (origin && new URL(previous.sourceUrl).origin !== origin)) continue
    const price = previous.prices.find(entry => entry.id === row.id && entry.unit === row.unit)
    if (price) return { report: previous, price }
  }
  return null
}

export function previousRetailComparison(feed: MarketFeed | null, report: RetailReport, row: RetailPrice, previousFeed?: MarketFeed | null) {
  const origin = new URL(report.sourceUrl).origin
  const observed = report.observedAt ? Date.parse(report.observedAt) : null
  let result: { report: RetailReport; price: RetailPrice } | null = null
  for (const snapshot of [feed, previousFeed]) {
    for (const previous of snapshot?.retailReports ?? []) {
      if (previous.marketId !== report.marketId || previous.observedOn > report.observedOn
        || (previous.observedOn === report.observedOn && (observed === null || !previous.observedAt || Date.parse(previous.observedAt) >= observed))
        || (result && compareReportOrder(previous, result.report) >= 0) || new URL(previous.sourceUrl).origin !== origin) continue
      const price = previous.prices.find(entry => entry.id === row.id && entry.unit === row.unit)
      if (price) result = { report: previous, price }
    }
  }
  return result
}

export const isOlderRetail = (report: RetailReport, now: number) => report.observedOn !== dhakaDay(now)
export const needsMetalReview = (notice: MetalBulletin, now: number) => now - Date.parse(notice.verifiedAt) > 2 * DAY_MS
