import { MARKET_CACHE_TTL_MS, STORAGE_KEYS, type MarketCacheData, type MarketQuote } from '../types'

const GRAMS_PER_TROY_OUNCE = 31.1034768
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function getCachedPrices(): MarketQuote | null {
  if (typeof window === 'undefined') return null
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEYS.MARKET_CACHE) ?? 'null')
    if (!cache || !positive(cache.goldPrice) || !positive(cache.silverPrice) || !positive(cache.timestamp)
      || cache.timestamp > Date.now()) return null
    return { goldPrice: cache.goldPrice, silverPrice: cache.silverPrice, timestamp: cache.timestamp, source: 'cached',
      provider: cache.provider === 'gold-api' ? cache.provider : undefined,
      metalsAsOf: positive(cache.metalsAsOf) ? cache.metalsAsOf : undefined,
      exchangeAsOf: positive(cache.exchangeAsOf) ? cache.exchangeAsOf : undefined }
  } catch { return null }
}

export async function fetchMarketPrices(force = false, signal?: AbortSignal): Promise<MarketQuote | null> {
  const cache = getCachedPrices()
  if (signal?.aborted || offline() || (!force && cache && Date.now() - cache.timestamp < MARKET_CACHE_TTL_MS)) return cache

  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 8000)
  const json = async (url: string) => {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal })
    if (!response.ok) throw new Error('Market provider unavailable')
    return response.json()
  }
  const metal = async (symbol: 'XAU' | 'XAG') => {
    const data = await json(`https://api.gold-api.com/price/${symbol}`)
    const asOf = Date.parse(data.updatedAt)
    if (data.symbol !== symbol || data.currency !== 'USD' || !positive(data.price) || !positive(asOf)) throw new Error('Invalid metal quote')
    return { usdPerOunce: data.price as number, asOf }
  }
  try {
    const [gold, silver, fx] = await Promise.all([metal('XAU'), metal('XAG'), json('https://api.exchangerate-api.com/v4/latest/USD')])
    if (fx.base !== 'USD' || !positive(fx.rates?.BDT) || !positive(fx.time_last_updated)) throw new Error('Invalid exchange rate')
    const timestamp = Date.now()
    const metalsAsOf = Math.min(gold.asOf, silver.asOf)
    const exchangeAsOf = fx.time_last_updated * 1000
    if (Math.max(gold.asOf, silver.asOf, exchangeAsOf) > timestamp + MARKET_CACHE_TTL_MS) throw new Error('Future quote date')
    const data: MarketCacheData = { goldPrice: gold.usdPerOunce / GRAMS_PER_TROY_OUNCE * fx.rates.BDT,
      silverPrice: silver.usdPerOunce / GRAMS_PER_TROY_OUNCE * fx.rates.BDT, timestamp, provider: 'gold-api', metalsAsOf, exchangeAsOf }
    if (!positive(data.goldPrice) || !positive(data.silverPrice)) throw new Error('Invalid converted rate')
    if (controller.signal.aborted) return cache
    try { localStorage.setItem(STORAGE_KEYS.MARKET_CACHE, JSON.stringify(data)) } catch { /* Still usable in memory. */ }
    // FX updates daily, unlike the spot feed. An old observation isn't live just because HTTP succeeded.
    const delayed = timestamp - metalsAsOf > MARKET_CACHE_TTL_MS || timestamp - exchangeAsOf > 48 * 3600_000
    return { ...data, source: offline() ? 'cached' : delayed ? 'delayed' : 'live' }
  } catch { return cache } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
    controller.abort()
  }
}
