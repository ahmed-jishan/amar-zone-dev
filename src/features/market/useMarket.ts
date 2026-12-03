'use client'

import { useEffect, useState } from 'react'
import { EMPTY_PREFERENCES, loadMarketFeed, readCachedMarketFeed, readMarketPreferences, saveMarketPreferences, type MarketLoad, type MarketPreferences } from './storage'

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
  const [result, setResult] = useState<MarketLoad>({ feed: null, state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const controller = new AbortController()
    setResult(previous => ({ feed: previous.feed ?? readCachedMarketFeed(), state: 'loading' }))
    void loadMarketFeed(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data)
    })
    return () => controller.abort()
  }, [attempt])
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setAttempt(value => value + 1) }
    const clock = window.setInterval(() => setNow(Date.now()), 30_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.clearInterval(clock)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [])
  return { ...result, now: Math.max(now, Date.now()), refresh: () => setAttempt(value => value + 1) }
}
