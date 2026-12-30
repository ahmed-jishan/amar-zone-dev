import { collectBackupPayload, compareRecords, getBackupCounts, hasUserRecords, guardRestorePreview, parsePortableBackup, restoreBackup, type BackupModule, type BackupPayload } from '@/lib/backup'

export type ApplyStrategy = 'merge' | 'replace'
export type RestoreReview = Awaited<ReturnType<typeof reviewRestore>>

// The encrypted transport and the UI never write stores. A reviewed snapshot is single-use.
export async function reviewRestore(input: unknown, signal?: AbortSignal, options: {
  checkSource?: () => Promise<void>; select?: (data: BackupPayload) => BackupPayload
} = {}) {
  const snapshot = await parsePortableBackup(input)
  signal?.throwIfAborted()
  const data = options.select ? options.select(snapshot.data) : snapshot.data
  const modules = Object.keys(data) as BackupModule[]
  if (!modules.length) throw new Error('There are no portable sections in this backup.')
  const selected = Object.fromEntries(modules.map(key => [key, true]))
  const local = collectBackupPayload(selected)
  const checkLocal = guardRestorePreview(data)
  let canceled = false
  let consumed = false
  const beforeCommit = () => {
    if (canceled || signal?.aborted) throw new Error('Restore canceled.')
    checkLocal()
  }
  return {
    createdAt: snapshot.createdAt, modules,
    fields: Object.fromEntries(modules.map(key => [key, Object.keys(data[key] ?? {})])) as Partial<Record<BackupModule, string[]>>,
    containsLocation: !!data.prefs?.location || data.namaz?.settings?.latitude !== undefined || data.namaz?.settings?.longitude !== undefined,
    incoming: getBackupCounts(data), local: getBackupCounts(local),
    ...compareRecords(data, local),
    /** Nothing entered here yet, so an exact copy cannot lose anything. */
    fresh: !hasUserRecords(local),
    cancel() { canceled = true },
    async confirm(strategy: ApplyStrategy) {
      if (consumed || (strategy !== 'merge' && strategy !== 'replace')) throw new Error('A new restore preview is required.')
      consumed = true
      beforeCommit()
      if (options.checkSource) { await options.checkSource(); beforeCommit() }
      const result = await restoreBackup(data, { strategy, beforeCommit })
      if (!result.success) throw new Error(result.error || 'Restore did not complete.')
      return result.restoredKeys
    },
  }
}
