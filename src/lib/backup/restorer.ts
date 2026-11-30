import { BACKUP_META_KEYS, BACKUP_STORAGE_KEYS as K, type BackupPayload, type EmergencySnapshot, type RestoreOptions, type RestorePreview, type RestoreResult } from './types'
import { collectBackupPayload, getBackupCounts, readBinding } from './collector'
import { computeDifferences, mergeBinding } from './merger'
import { has, inventory, isObject, portableFields, privateNote, type Fields } from './inventory'
import { normalizeMoneyCollection } from './money-consistency'

const storeKeys = new Set<string>(inventory.map(b => b.key))
const snapshotId = () => `${BACKUP_META_KEYS.snapshotPrefix}${Date.now()}-${Math.random().toString(36).slice(2)}`
const message = (e: unknown) => e instanceof Error ? e.message : 'Storage operation failed.'

function persistSnapshot(key: string, data: Record<string, string | null>): EmergencySnapshot {
  if (!key.startsWith(BACKUP_META_KEYS.snapshotPrefix) || localStorage.getItem(key) !== null) throw new Error('Invalid or occupied recovery key.')
  const snapshot: EmergencySnapshot = { version: 2, timestamp: new Date().toISOString(), keys: Object.keys(data), data }
  const bytes = JSON.stringify(snapshot)
  try {
    localStorage.setItem(key, bytes)
    if (localStorage.getItem(key) !== bytes) throw new Error('Recovery copy did not verify.')
  } catch (e) {
    // No application key has been changed. Never downgrade to a keys-only recovery copy.
    try { if (localStorage.getItem(key) !== null) localStorage.removeItem(key) } catch { /* Storage may be unavailable. */ }
    throw new Error(`Cannot save a complete recovery copy. No data was restored. ${message(e)}`)
  }
  return snapshot
}
export function createEmergencySnapshot(key = snapshotId()) {
  return persistSnapshot(key, Object.fromEntries(Array.from(storeKeys, k => [k, localStorage.getItem(k)])))
}

function readSnapshot(key: string): EmergencySnapshot | null {
  if (!key.startsWith(BACKUP_META_KEYS.snapshotPrefix)) return null
  const raw = localStorage.getItem(key)
  if (!raw) return null
  const s = JSON.parse(raw)
  if (!isObject(s) || s.version !== 2 || typeof s.timestamp !== 'string' || !Number.isFinite(Date.parse(s.timestamp)) || !Array.isArray(s.keys) || !isObject(s.data)) return null
  const data = s.data
  if (!s.keys.length || s.keys.length !== Object.keys(data).length || new Set(s.keys).size !== s.keys.length ||
      s.keys.some(k => typeof k !== 'string' || !storeKeys.has(k) || !has(data, k) || (data[k] !== null && typeof data[k] !== 'string'))) return null
  return s as unknown as EmergencySnapshot
}

function restoreOriginals(key: string, snapshot: EmergencySnapshot): boolean {
  try {
    // Free space from new/expanded values first, so restoring old values fits the original quota.
    const changed = snapshot.keys.map(k => ({ k, old: snapshot.data[k], now: localStorage.getItem(k) })).filter(e => e.old !== e.now)
    changed.sort((a, b) => (a.old?.length ?? 0) - (a.now?.length ?? 0) - (b.old?.length ?? 0) + (b.now?.length ?? 0))
    for (const { k, old } of changed) if (old === null) localStorage.removeItem(k)
    for (const { k, old } of changed) if (old !== null) localStorage.setItem(k, old)
    if (snapshot.keys.some(k => localStorage.getItem(k) !== snapshot.data[k])) return false
    localStorage.removeItem(key)
    return localStorage.getItem(key) === null
  } catch { return false }
}
export function rollbackToSnapshot(key: string): boolean {
  try { const snapshot = readSnapshot(key); return !!snapshot && restoreOriginals(key, snapshot) } catch { return false }
}

/** Keep a guard in memory while the preview is open; no storage values leave this closure. */
export function guardRestorePreview(payload: BackupPayload): () => void {
  const prior = Array.from(portableFields(payload).keys(), ({ key }) => [key, localStorage.getItem(key)] as const)
  return () => { if (prior.some(([key, raw]) => localStorage.getItem(key) !== raw)) throw new Error('Local data changed. Preview the backup again.') }
}

function overlay(local: unknown, patch: unknown): unknown {
  if (!isObject(local) || !isObject(patch)) return patch
  return Object.fromEntries([...Object.entries(local), ...Object.entries(patch).map(([k, v]) => [k, overlay(local[k], v)])])
}

export function applyRestore(payload: BackupPayload, options: RestoreOptions): RestoreResult {
  let recovery: { key: string; snapshot: EmergencySnapshot } | undefined
  try {
    if (options.strategy !== 'merge' && options.strategy !== 'replace') throw new Error('Restore canceled or unsupported strategy.')
    const fields = portableFields(payload, options.selectedModules)
    if (fields.size === 0) throw new Error('No portable data selected for restore.')
    const before: Record<string, string | null> = {}, after: Record<string, string> = {}
    if (listSnapshots().length) throw new Error('An unfinished restore needs recovery in File Backup before another restore.')
    for (const [b, incoming] of Array.from(fields)) {
      const raw = localStorage.getItem(b.key)
      const existing = raw === null ? undefined : readBinding(b, raw)
      let next = options.strategy === 'merge' ? mergeBinding(b, existing?.portable, incoming) : incoming
      if (b.key === K.notes) {
        const localNotes: Fields[] = Array.isArray(existing?.value) ? existing.value : []
        const privateRows = localNotes.filter(privateNote)
        const privateIds = new Set(privateRows.map(note => note.id))
        const privateLinks = new Map(localNotes.map(n => [n.id, Array.isArray(n.linkedNoteIds) ? n.linkedNoteIds.filter(id => privateIds.has(id)) : []]))
        const publicRows = (next as Fields[]).filter(n => !privateIds.has(n.id)).map(n => {
          const retained = privateLinks.get(n.id) ?? []
          if (!Array.isArray(n.linkedNoteIds) && !retained.length) return n
          return { ...n, linkedNoteIds: [...(Array.isArray(n.linkedNoteIds) ? n.linkedNoteIds.filter(id => !privateIds.has(id)) : []), ...retained] }
        })
        next = [...publicRows, ...privateRows]
      } else if (b.key === K.tasks && options.strategy === 'merge' && isObject(existing?.state) && Array.isArray(existing.state.tasks) && isObject(next)) {
        // A merge keeps links already on this device. Never accept a source from the portable payload.
        const sources = new Map(existing.state.tasks.filter(isObject).flatMap(t => isObject(t.mailFollowUp) && isObject(t.mailFollowUp.source) ? [[t.id, t.mailFollowUp.source] as const] : []))
        const keepSource = (t: unknown) => isObject(t) && isObject(t.mailFollowUp) && sources.has(t.id) ? { ...t, mailFollowUp: { ...t.mailFollowUp, source: sources.get(t.id) } } : t
        if (Array.isArray(next.tasks)) next.tasks = next.tasks.map(keepSource)
        if (next.focusedTask) next.focusedTask = keepSource(next.focusedTask)
      } else if (b.key === K.money && !existing && !has(next as Fields, 'wallets')) {
        next = normalizeMoneyCollection(next as NonNullable<BackupPayload['money']>)
      }
      if (b.version !== undefined) {
        let state: unknown
        if (b.stateField) state = { ...(existing?.state as Fields), [b.stateField]: next }
        else if (b.key === K.settings || b.key === K.namazPrefs || b.key === K.namaz) state = overlay(existing?.state, next)
        else state = { ...(existing?.state as Fields), ...next as Fields }
        const wrapper = isObject(existing?.stored) && has(existing.stored, 'state') ? existing.stored : {}
        next = { ...wrapper, state, version: wrapper.version ?? b.version }
      } else if (b.key === K.zakat) next = overlay(existing?.state, next)
      const bytes = b.text ? String(next) : JSON.stringify(next)
      readBinding(b, bytes) // Verify the final on-disk shape, including any merge, without a write.
      if (raw !== bytes) { before[b.key] = raw; after[b.key] = bytes }
    }
    const growth = (k: string) => after[k].length - (before[k]?.length ?? -k.length)
    const keys = Object.keys(after).sort((a, b) => growth(a) - growth(b))
    options.beforeCommit?.()
    if (!keys.length) return { success: true, restoredKeys: [], rolledBack: false }
    const key = snapshotId()
    if (keys.some(k => localStorage.getItem(k) !== before[k])) throw new Error('Local data changed during restore. Preview the file again.')
    recovery = { key, snapshot: persistSnapshot(key, before) }
    for (const k of keys) localStorage.setItem(k, after[k])
    for (const k of keys) if (localStorage.getItem(k) !== after[k]) throw new Error(`Restore did not verify: ${k}`)
    localStorage.removeItem(key) // Do not retain extra copies of device PINs or private notes.
    if (localStorage.getItem(key) !== null) throw new Error('Could not remove the recovery copy.')
    return { success: true, restoredKeys: keys, rolledBack: false }
  } catch (e) {
    const rolledBack = !!recovery && restoreOriginals(recovery.key, recovery.snapshot)
    const incomplete = recovery && !rolledBack
    return { success: false, restoredKeys: [], rolledBack, snapshotKey: incomplete ? recovery?.key : undefined,
      error: incomplete ? `${message(e)} Automatic rollback was not verified. Retry recovery before using the app.` : message(e) }
  }
}
export async function restoreBackup(payload: BackupPayload, options: RestoreOptions) { return applyRestore(payload, options) }

export function listSnapshots(): { key: string; timestamp: string }[] {
  const entries = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key?.startsWith(BACKUP_META_KEYS.snapshotPrefix)) continue
    try { const snapshot = readSnapshot(key); if (snapshot) entries.push({ key, timestamp: snapshot.timestamp }) } catch { /* Unusable journal. */ }
  }
  return entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
}
export function validateRestoredData() { try { collectBackupPayload(); return true } catch { return false } }
export function buildRestorePreview(backup: BackupPayload, sizeBytes: number): RestorePreview {
  const local = collectBackupPayload()
  return { backupCreatedAt: '', backupSizeBytes: sizeBytes, counts: getBackupCounts(backup), localCounts: getBackupCounts(local), differences: computeDifferences(backup, local) }
}
