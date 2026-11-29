'use client'

import { useSyncExternalStore } from 'react'
import { durableStorageNotices } from './durablePersist'

export function DurableStorageNotice() {
  const message = useSyncExternalStore(durableStorageNotices.subscribe, durableStorageNotices.getSnapshot, () => '')
  return message ? <p role="alert" className="m-2 rounded-xl border border-amber-500 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">{message}</p> : null
}

export default DurableStorageNotice
