'use client'

import { useEffect } from 'react'
import { useZakatStore } from '../store/zakatStore'
import { marketQuoteFreshUntil } from '../types'

export function useMarketPrice(active = true) {
  const mode = useZakatStore(s => s.inputs.marketMode)
  const reloadRevision = useZakatStore(s => s.reloadRevision)
  const quote = useZakatStore(s => s.quote)
  const refresh = useZakatStore(s => s.refreshMarket)
  const expire = useZakatStore(s => s.expireMarketQuote)
  const stop = useZakatStore(s => s.stopMarketRefresh)
  useEffect(() => {
    if (!active || mode !== 'live') return
    const online = () => { void refresh(true) }
    if (navigator.onLine === false) stop()
    else void refresh()
    window.addEventListener('offline', stop)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('offline', stop)
      window.removeEventListener('online', online)
      stop()
    }
  }, [active, mode, reloadRevision, refresh, stop])
  useEffect(() => {
    if (!active || mode !== 'live' || quote?.source !== 'live') return
    const timer = setTimeout(() => expire(quote), Math.max(0, marketQuoteFreshUntil(quote) - Date.now()))
    return () => clearTimeout(timer)
  }, [active, mode, quote, expire])
}
