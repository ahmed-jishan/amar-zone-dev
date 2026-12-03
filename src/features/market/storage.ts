import { isBuiltInProduct, isMetal, isProduct, isUnit, validUnit, type WatchId } from './catalog'
import { isRecord, MAX_FEED_SIZE, publicMarketFeedUrl, validMarketId, validateMarketFeed, type MarketFeed } from './feed'
import type { Basket } from './basket'

export { MAX_FEED_SIZE } from './feed'
export const MARKET_PREFS_KEY = 'selfsync_market_prefs_v1'
export const MARKET_CACHE_KEY = 'selfsync_market_cache_v1'
export const BUNDLED_MARKET_FEED = '/market-prices.json'
const MAX_CACHE_SIZE = MAX_FEED_SIZE + 2048
const MAX_PREFS_LENGTH = 256 * 1024

export interface MarketPreferences {
  version: 1
  marketId: string | null
  favorites: WatchId[]
  basket: Basket
}

export const EMPTY_PREFERENCES: MarketPreferences = { version: 1, marketId: null, favorites: [], basket: {} }

export function readMarketPreferences(): MarketPreferences {
  try {
    const raw = localStorage.getItem(MARKET_PREFS_KEY)
    if (!raw || raw.length > MAX_PREFS_LENGTH) return EMPTY_PREFERENCES
    const data: unknown = JSON.parse(raw)
    if (!isRecord(data) || data.version !== 1) return EMPTY_PREFERENCES
    const marketId = validMarketId(data.marketId) ? data.marketId : null
    const favorites = Array.isArray(data.favorites)
      ? [...new Set(data.favorites.filter((id): id is WatchId => isProduct(id) || isMetal(id)))] : []
    const basket: Basket = {}
    if (isRecord(data.basket)) {
      for (const [id, entry] of Object.entries(data.basket)) {
        if (!isProduct(id) || !isRecord(entry) || !isUnit(entry.unit) || (isBuiltInProduct(id) && !validUnit(id, entry.unit)) || typeof entry.quantity !== 'string'
          || typeof entry.shopPrice !== 'string' || entry.quantity.length > 16 || entry.shopPrice.length > 16) continue
        basket[id] = { unit: entry.unit, quantity: entry.quantity, shopPrice: entry.shopPrice }
      }
    }
    return { version: 1, marketId, favorites, basket }
  } catch { return EMPTY_PREFERENCES }
}

export function saveMarketPreferences(preferences: MarketPreferences) {
  try {
    const previous = localStorage.getItem(MARKET_PREFS_KEY)
    if (previous !== null) {
      if (previous.length > MAX_PREFS_LENGTH) return false
      const data: unknown = JSON.parse(previous)
      if (!isRecord(data) || data.version !== 1) return false
    }
    const serialized = JSON.stringify(preferences)
    if (serialized.length > MAX_PREFS_LENGTH) return false
    localStorage.setItem(MARKET_PREFS_KEY, serialized)
    return true
  } catch { return false }
}

export function marketEndpoint(config = process.env.NEXT_PUBLIC_MARKET_FEED_URL) {
  if (!config?.trim()) return BUNDLED_MARKET_FEED
  return publicMarketFeedUrl(config.trim())?.href ?? null
}

const validEndpoint = (endpoint: string | null): endpoint is string => endpoint === BUNDLED_MARKET_FEED || !!publicMarketFeedUrl(endpoint)

export function readCachedMarketFeed(endpoint = marketEndpoint(), now = Date.now()): MarketFeed | null {
  if (!validEndpoint(endpoint)) return null
  try {
    const raw = localStorage.getItem(MARKET_CACHE_KEY)
    if (!raw || raw.length > MAX_CACHE_SIZE || new TextEncoder().encode(raw).byteLength > MAX_CACHE_SIZE) return null
    const cache: unknown = JSON.parse(raw)
    return isRecord(cache) && cache.endpoint === endpoint ? validateMarketFeed(cache.feed, now, endpoint) : null
  } catch { return null }
}

export interface MarketLoad {
  feed: MarketFeed | null
  state: 'loading' | 'ready' | 'saved' | 'unreachable'
}

async function readFeedBody(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > MAX_FEED_SIZE) {
        void reader.cancel().catch(() => undefined)
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
  } finally { reader.releaseLock() }
}

export async function loadMarketFeed(signal: AbortSignal, endpoint = marketEndpoint()): Promise<MarketLoad> {
  const fallback = (): MarketLoad => {
    const feed = readCachedMarketFeed(endpoint)
    return { feed, state: feed ? 'saved' : 'unreachable' }
  }
  if (!validEndpoint(endpoint) || signal.aborted || (endpoint !== BUNDLED_MARKET_FEED && typeof navigator !== 'undefined' && navigator.onLine === false)) return fallback()

  const controller = new AbortController()
  const abort = () => controller.abort()
  const timeout = setTimeout(abort, 8000)
  signal.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetch(endpoint, {
      signal: controller.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    })
    if (!response.ok || Number(response.headers.get('Content-Length')) > MAX_FEED_SIZE) return fallback()
    const body = await readFeedBody(response)
    if (controller.signal.aborted || body === null) return fallback()
    const feed = validateMarketFeed(JSON.parse(body), Date.now(), endpoint)
    if (!feed) return fallback()
    const previous = readCachedMarketFeed(endpoint)
    if (previous?.publishedAt && (!feed.publishedAt || Date.parse(feed.publishedAt) < Date.parse(previous.publishedAt))) return { feed: previous, state: 'saved' }
    // Only a versioned release replaces the previous review, including an intentional withdrawal.
    if (feed.publishedAt) {
      try { localStorage.setItem(MARKET_CACHE_KEY, JSON.stringify({ endpoint, feed })) } catch { /* Keep a valid response in memory. */ }
    }
    return { feed, state: 'ready' }
  } catch { return fallback() } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}
