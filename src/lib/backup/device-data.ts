import { NAMAZ_STORAGE_KEYS, STORAGE_KEYS } from '@/features/namaz/constants/storageKeys'
import { MARKET_CACHE_KEY, MARKET_PREFS_KEY } from '@/features/market/storage'
import { BACKUP_META_KEYS, BACKUP_STORAGE_KEYS } from './types'

const exact = new Set<string>([
  ...Object.values(BACKUP_STORAGE_KEYS), ...Object.values(NAMAZ_STORAGE_KEYS), ...Object.values(STORAGE_KEYS), BACKUP_META_KEYS.lastFileCheck, BACKUP_META_KEYS.cloudState,
  'amar-zone-tasks', 'amar-zone-settings', 'amar-zone-namaz', 'amar-zone-money-v2', 'amar-zone-gdrive-token', 'amar-zone-gdrive-backup-file-id',
  'selfsync-storage-repair-version', 'selfsync-device-id', 'selfsync-permission-onboarding-v1', 'selfsync-pin-retry-v1', 'selfsync-task-schedule-v1',
  'selfsync-fired-alerts-v1', 'selfsync-bell-position', 'selfsync-ai-v1', 'selfsync-calculator-v2', 'az-tasks-onboarding-seen', 'az-zakat-market-cache', 'quran-playback-state',
  'selfsync-money-skipped-schedule-v1', 'selfsync-gmail-protected-senders', 'selfsync-gmail-accounts-v1',
  MARKET_CACHE_KEY, MARKET_PREFS_KEY,
])
export function getDeviceDataKeys(storage: Storage): string[] {
  const keys = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (k && (exact.has(k) || k.startsWith(BACKUP_META_KEYS.snapshotPrefix) || k.startsWith('selfsync-gmail-op-v1:') || k.startsWith('selfsync-gmail-senders-v1:') || k.startsWith('selfsync-gmail-jobs-v1:') || k.startsWith('selfsync-gmail-replies-v1:'))) keys.push(k)
  }
  return keys
}

export function clearDeviceData(): number {
  const stores = typeof sessionStorage === 'undefined' ? [localStorage] : [localStorage, sessionStorage]
  const entries = stores.flatMap(store => getDeviceDataKeys(store).map(key => ({ store, key, raw: store.getItem(key) })))
  try {
    for (const { store, key } of entries) store.removeItem(key)
    if (entries.some(({ store, key }) => store.getItem(key) !== null)) throw new Error('Erase did not verify.')
  } catch {
    for (const { store, key, raw } of entries) if (raw !== null && store.getItem(key) === null) store.setItem(key, raw)
    throw new Error('Could not erase all local SelfSync data.')
  }
  return entries.length
}
