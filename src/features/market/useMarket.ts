'use client'

import { useEffect, useRef, useState } from 'react'
import { dhakaDay } from './catalog'
import { needsMetalReview } from './feed'
import { INITIAL_MARKET_SYNC, startMarketSync } from './marketSync'
import { EMPTY_PREFERENCES, loadMarketFeed, readCachedMarketFeed, readMarketPreferences, saveMarketPreferences, type MarketPreferences } from './storage'

export function useMarketPreferences() {
  const [preferences, setPreferences] = useState(EMPTY_PREFERENCES)
  const [ready, setReady] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  useEffect(() => {
    setPreferences(readMarketPreferences())
    setReady(true)
  }, [])

  function update(next: Omit<MarketPreferences, 'version'>) {
    const value: MarketPreferences = { ...next, version: 1 }
    setPreferences(value)
    setSaveFailed(!saveMarketPreferences(value))
  }

  return { preferences, ready, saveFailed, update }
}

export function useMarketFeed() {
  const [result, setResult] = useState(INITIAL_MARKET_SYNC)
  const refreshRef = useRef<(() => void) | null>(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const sync = startMarketSync({
      cached: readCachedMarketFeed(),
      load: loadMarketFeed,
      available: () => document.visibilityState === 'visible' && navigator.onLine !== false,
      onChange: setResult,
    })
    const { updateAvailability } = sync
    refreshRef.current = sync.refresh
    document.addEventListener('visibilitychange', updateAvailability)
    window.addEventListener('online', updateAvailability)
    window.addEventListener('offline', updateAvailability)
    return () => {
      sync.stop()
      refreshRef.current = null
      document.removeEventListener('visibilitychange', updateAvailability)
      window.removeEventListener('online', updateAvailability)
      window.removeEventListener('offline', updateAvailability)
    }
  }, [])

  const hasRetail = !!result.feed?.retailReports.length
  const metals = result.feed?.metals
  useEffect(() => {
    if (!hasRetail && !metals) return
    let clock: number | undefined
    function tick() {
      const current = Date.now()
      setNow(previous => (
        (hasRetail && dhakaDay(previous) !== dhakaDay(current)) ||
        (metals && needsMetalReview(metals, previous) !== needsMetalReview(metals, current))
      ) ? current : previous)
    }
    function syncClock() {
      window.clearInterval(clock)
      if (document.visibilityState !== 'visible') return
      tick()
      clock = window.setInterval(tick, 30_000)
    }
    syncClock()
    document.addEventListener('visibilitychange', syncClock)
    return () => {
      window.clearInterval(clock)
      document.removeEventListener('visibilitychange', syncClock)
    }
  }, [hasRetail, metals])
  return { ...result, now: Math.max(now, Date.now()), refresh: () => refreshRef.current?.() }
}
