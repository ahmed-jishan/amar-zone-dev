import type { MarketFeed } from './feed'
import type { MarketLoad } from './storage'

const INTERVAL_MS = 5 * 60_000
const COALESCE_MS = 150

export interface MarketSyncState extends MarketLoad {
  checking: boolean
  checkedAt: number | null
  priorFeed: MarketFeed | null
}

export const INITIAL_MARKET_SYNC: MarketSyncState = {
  feed: null, state: 'loading', checking: false, checkedAt: null, priorFeed: null,
}

export function startMarketSync({ cached, load, available, onChange }: {
  cached: MarketFeed | null
  load: (signal: AbortSignal) => Promise<MarketLoad>
  available: () => boolean
  onChange: (snapshot: MarketSyncState) => void
}) {
  let active = available()
  let closed = false
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let snapshot: MarketSyncState = {
    ...INITIAL_MARKET_SYNC, feed: cached, state: cached ? 'saved' : active ? 'loading' : 'unreachable',
  }

  function publish(change: Partial<MarketSyncState>) {
    snapshot = { ...snapshot, ...change }
    onChange(snapshot)
  }

  function schedule(delay: number) {
    clearTimeout(timer)
    if (active && !closed) timer = setTimeout(() => void check(), delay)
  }

  function updateAvailability() {
    if (closed) return
    const next = available()
    if (active === next) return
    active = next
    if (active) {
      if (!request) schedule(COALESCE_MS)
    } else {
      clearTimeout(timer)
      request?.abort()
      if (snapshot.checking || snapshot.state === 'loading') {
        publish({ checking: false, state: snapshot.state === 'loading' ? 'unreachable' : snapshot.state })
      }
    }
  }

  async function check() {
    updateAvailability()
    if (closed || !active || request) return
    clearTimeout(timer)
    const controller = new AbortController()
    request = controller
    publish({ checking: true })

    let loaded: MarketLoad
    try {
      loaded = await load(controller.signal)
    } catch {
      loaded = { feed: null, state: 'unreachable' }
    }
    updateAvailability()
    // Keep the slot until the old request settles, even after aborting it on pause.
    request = undefined
    if (closed || !active) return
    if (controller.signal.aborted) {
      schedule(COALESCE_MS)
      return
    }

    const previous = snapshot.feed
    const previousAt = previous?.publishedAt ? Date.parse(previous.publishedAt) : -Infinity
    const currentAt = loaded.feed?.publishedAt ? Date.parse(loaded.feed.publishedAt) : -Infinity
    if (loaded.state === 'ready' && loaded.feed && currentAt >= previousAt) {
      failures = 0
      publish({
        feed: loaded.feed, state: 'ready', checking: false,
        checkedAt: loaded.feed.publishedAt ? Date.now() : snapshot.checkedAt,
        priorFeed: previous?.publishedAt && currentAt > previousAt ? previous : snapshot.priorFeed,
      })
    } else {
      failures = Math.min(failures + 1, 3)
      const feed = previous ?? loaded.feed
      publish({ feed, state: feed ? 'saved' : 'unreachable', checking: false })
    }
    schedule(INTERVAL_MS * 2 ** Math.max(0, failures - 1))
  }

  onChange(snapshot)
  schedule(COALESCE_MS)

  return {
    refresh: () => void check(),
    updateAvailability,
    stop() {
      closed = true
      clearTimeout(timer)
      request?.abort()
    },
  }
}
