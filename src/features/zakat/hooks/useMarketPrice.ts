'use client'

import { useEffect } from 'react'
import { useZakatStore } from '../store/zakatStore'
import { MARKET_CACHE_TTL_MS } from '../types'

export function useMarketPrice() {
  const mode = useZakatStore(s => s.inputs.marketMode)
  const quote = useZakatStore(s => s.quote)
  const refresh = useZakatStore(s => s.refreshMarket)
  const markCached = useZakatStore(s => s.markMarketCached)
  useEffect(() => {
    if (mode !== 'live') return
    const online = () => { void refresh(true) }
    if (navigator.onLine === false) markCached()
    else void refresh()
    window.addEventListener('offline', markCached)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('offline', markCached)
      window.removeEventListener('online', online)
      markCached()
    }
  }, [mode, refresh, markCached])
  useEffect(() => {
    if (mode !== 'live' || quote?.source !== 'live') return
    const freshUntil = Math.min(quote.timestamp, quote.metalsAsOf ?? quote.timestamp) + MARKET_CACHE_TTL_MS
    const timer = setTimeout(markCached, Math.max(0, freshUntil - Date.now()))
    return () => clearTimeout(timer)
  }, [mode, quote, markCached])
}
