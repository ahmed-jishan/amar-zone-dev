import type { StateCreator, StoreApi } from 'zustand'
import { persist, type PersistStorage } from 'zustand/middleware'
import { inventory, isObject } from '@/lib/backup/inventory'

type StoreName = 'selfsync-tasks' | 'selfsync-money-v2'
export class DurableStorageError extends Error {}

const notices = new Map<StoreName, string>()
const listeners = new Set<() => void>()
export const durableStorageNotices = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
  getSnapshot: () => Array.from(notices.values()).join(' '),
}
function notice(name: StoreName, message?: string) {
  if (notices.get(name) === message) return
  if (message) notices.set(name, message); else notices.delete(name)
  for (const listener of listeners) listener()
}

// Use Zustand's hydration/SSR lifecycle, but never its publish-then-write setter.
// These two stores have synchronous Web Storage and flat, immutable persisted slices.
export function durablePersist<T extends object, P extends object>(initialize: StateCreator<T>, options: {
  name: StoreName; partialize: (state: T) => P; merge?: (saved: unknown, current: T) => T
}): StateCreator<T, [], [['zustand/persist', P]]> {
  return (publish, get, api) => {
    const { name, partialize } = options
    const label = name === 'selfsync-tasks' ? 'Tasks' : 'Money'
    const binding = inventory.find(b => b.key === name)!
    let initial: T
    let previousBytes: string | null | undefined
    const fail = (reason: string): never => {
      const message = `Not saved: ${label}. ${reason}`
      notice(name, message)
      throw new DurableStorageError(message)
    }
    function read() {
      try { return localStorage.getItem(name) } catch { return fail('Device storage is unavailable. Allow storage, then reload.') }
    }
    const storage = {
      getItem() {
        previousBytes = undefined
        if (typeof window === 'undefined' && !('localStorage' in globalThis)) return null
        const bytes = read()
        if (bytes === null) { previousBytes = null; return null }
        try {
          const record = JSON.parse(bytes)
          if (!isObject(record) || !isObject(record.state) || (record.version !== undefined && record.version !== 0)) throw new Error()
          const state = record.state
          // Validate known fields, but hydrate the original values, not backup projections/repairs.
          const checked = binding.parse(state, name)
          if (!isObject(checked) || !Object.keys(checked).length) throw new Error()
          const saved = Object.fromEntries(Object.keys(partialize(initial)).filter(k => Object.hasOwn(state, k)).map(k => [k, state[k]])) as P
          previousBytes = bytes
          return { state: saved, version: 0 }
        } catch { return fail('Existing data is unreadable or unsupported. It was left untouched. Recover a trusted backup before editing.') }
      },
      setItem(_key, record) {
        if (previousBytes === undefined) fail('Existing storage could not be loaded. Reload after restoring access or recovering a backup.')
        if (read() !== previousBytes) fail('Stored data changed since it was loaded. Reload to review it before editing.')
        let bytes: string
        try { bytes = JSON.stringify(record); localStorage.setItem(name, bytes) } catch {
          return fail('The device could not store this change. Free space or allow storage, then try again.')
        }
        if (read() !== bytes) fail('The device did not verify the write. Reload to check the saved data before retrying.')
        previousBytes = bytes
      },
      removeItem() {
        try { localStorage.removeItem(name) } catch { return fail('The device could not clear storage.') }
        previousBytes = null
      },
    } satisfies PersistStorage<P>

    return persist<T, [], [], P>((_set, _get, store) => {
      const durableSet: StoreApi<T>['setState'] = (update, replace) => {
        const current = get()
        const patch = typeof update === 'function' ? (update as (s: T) => T | Partial<T>)(current) : update
        if (Object.is(patch, current)) return
        const next = replace ? patch as T : { ...current, ...patch }
        const old = partialize(current), saved = partialize(next)
        if ((Object.keys(saved) as (keyof P)[]).some(k => !Object.is(old[k], saved[k]))) {
          if (!store.persist.hasHydrated()) fail('Existing data could not be loaded. No records were replaced. Restore access or recover a backup, then reload.')
          storage.setItem(name, { state: saved, version: 0 })
          notice(name)
        }
        publish(next, true)
      }
      store.setState = durableSet
      initial = initialize(durableSet, get, store)
      return initial
    }, {
      name, partialize, storage, version: 0,
      merge(saved, current) {
        const defaults = { ...current, ...partialize(initial) }
        return options.merge ? options.merge(saved, defaults) : { ...defaults, ...saved as Partial<T> }
      },
      onRehydrateStorage: () => (_state, error) => {
        if (error) notice(name, error instanceof DurableStorageError ? error.message : `Not saved: ${label}. Existing data could not be loaded; it was left untouched.`)
        else notice(name)
      },
    })(publish, get, api)
  }
}
