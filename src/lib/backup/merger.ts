import { BACKUP_STORAGE_KEYS as K, type BackupPayload, type BackupDifferences } from './types'
import { normalizeMergedMoneyCollection } from './money-consistency'
import { collectBackupPayload, getBackupCounts, getTotalAmount, hasUserRecords } from './collector'
import { has, inventory, isObject, portableFields, putField, type Binding, type Fields } from './inventory'

function identity(v: unknown): unknown {
  if (!isObject(v)) return v
  return v.id ?? v.month ?? v.date ?? v.category ?? (v.surah !== undefined ? `${v.surah}:${v.ayah}` : undefined)
}
function stamp(v: Fields) {
  const time = v.updatedAt ?? v.markedAt ?? v.createdAt
  return typeof time === 'number' ? time : typeof time === 'string' ? Date.parse(time) : 0
}

// Only recurse into validated portable structures; record arrays merge by domain identity, never by position.
function combine(local: unknown, incoming: unknown, path: string): unknown {
  if (Array.isArray(local) && Array.isArray(incoming)) {
    if (path === 'netWorthHistory') {
      // Multiple legitimate snapshots can share a date, including repeated unchanged readings.
      const counts = new Map<string, number>()
      for (const v of local) { const k = JSON.stringify(v); counts.set(k, (counts.get(k) ?? 0) + 1) }
      return [...local, ...incoming.filter(v => { const k = JSON.stringify(v), n = counts.get(k) ?? 0; counts.set(k, n - 1); return n <= 0 })]
    }
    const map = new Map(local.map(v => [identity(v), v]))
    for (const v of incoming) {
      const key = identity(v), old = map.get(key)
      if (old === undefined) map.set(key, v)
      else if (isObject(v) && isObject(old)) {
        if (path === 'records') {
          const prayers = { ...old.prayers as Fields }
          for (const [name, status] of Object.entries(v.prayers as Fields)) if (status !== 'pending') prayers[name] = status
          map.set(key, { ...old, prayers })
        } else if (path === 'loans') {
          const a = new Set((old.entries as Fields[]).map(e => e.id)), b = new Set((v.entries as Fields[]).map(e => e.id))
          const localOnly = Array.from(a).some(id => !b.has(id)), incomingOnly = Array.from(b).some(id => !a.has(id))
          if (localOnly && incomingOnly) throw new Error('A loan has conflicting payment histories. Review a replacement instead of merging.')
          if (incomingOnly) map.set(key, v)
        } else if (stamp(v) > stamp(old)) map.set(key, v)
      }
    }
    return Array.from(map.values())
  }
  if (isObject(local) && isObject(incoming)) {
    if ('status' in incoming && 'status' in local && path !== 'money') return stamp(incoming) > stamp(local) ? incoming : local
    return Object.fromEntries([...Object.entries(local), ...Object.entries(incoming).map(([key, v]) => [key, combine(local[key], v, key)])])
  }
  return incoming
}

export function mergeBinding(b: Binding, local: unknown, incoming: unknown): unknown {
  if (local === undefined) return incoming
  // The empty Cash wallet of a first launch is not a real balance. Keeping its zero would lose the opening cash in the backup.
  if (b.key === K.money && isObject(incoming) && has(incoming, 'wallets') && !hasUserRecords({ money: local as BackupPayload['money'] })) return { ...local as Fields, ...incoming }
  if (b.key === K.prayerLogs) {
    const days = { ...local as Fields }
    for (const [date, log] of Object.entries(incoming as Fields)) {
      const day = { ...days[date] as Fields }
      for (const [key, entry] of Object.entries(log as Fields)) {
        const existing = Object.keys(day).find(name => name.toLowerCase() === key.toLowerCase()) ?? key
        day[existing] = combine(day[existing], entry, key)
      }
      days[date] = day
    }
    return days
  }
  const merged = combine(local, incoming, b.field ?? b.module)
  if (b.key === K.money && isObject(incoming) && (has(incoming, 'wallets') || has(incoming, 'transactions'))) {
    return normalizeMergedMoneyCollection(merged as NonNullable<BackupPayload['money']>, incoming as NonNullable<BackupPayload['money']>, local as NonNullable<BackupPayload['money']>)
  }
  return merged
}

export function mergeBackup(incoming: BackupPayload, local: BackupPayload): BackupPayload {
  const a = portableFields(local), b = portableFields(incoming), result: Fields = {}
  for (const binding of inventory) {
    if (a.has(binding) || b.has(binding)) putField(result, binding, b.has(binding) ? mergeBinding(binding, a.get(binding), b.get(binding)) : a.get(binding))
  }
  return result as BackupPayload
}

export function computeDifferences(backup: BackupPayload, local = collectBackupPayload()): BackupDifferences {
  function absent<T extends { id: string }>(a?: T[], b?: T[]) {
    if (!b) return 0 // Absent in the file: this field will not be touched.
    const ids = new Set(b.map(v => v.id))
    return a?.filter(v => !ids.has(v.id)).length ?? 0
  }
  return {
    newerLocalTasks: absent(local.tasks?.tasks, backup.tasks?.tasks), newerLocalTransactions: absent(local.money?.transactions, backup.money?.transactions),
    newerLocalLoans: absent(local.money?.loans, backup.money?.loans), newerLocalSavingsGoals: absent(local.money?.savingsGoals, backup.money?.savingsGoals),
    newerLocalNotes: absent(local.notes?.notes, backup.notes?.notes), newerLocalBmiRecords: absent(local.health?.bmiRecords, backup.health?.bmiRecords),
    localAmountBdt: getTotalAmount(local), backupAmountBdt: getTotalAmount(backup),
  }
}
/** What each restore choice means for records people entered: gone after Replace, or decided one way by Merge. */
export function compareRecords(incoming: BackupPayload, local: BackupPayload) {
  let onlyHere = 0, different = 0
  const pairs: [readonly unknown[] | undefined, readonly unknown[] | undefined][] = [
    [incoming.tasks?.tasks, local.tasks?.tasks], [incoming.notes?.notes, local.notes?.notes], [incoming.health?.bmiRecords, local.health?.bmiRecords],
    ...(['transactions', 'loans', 'budgets', 'savingsGoals', 'subscriptions', 'recurringTemplates', 'assets'] as const).map(k =>
      [incoming.money?.[k], local.money?.[k]] as [readonly unknown[] | undefined, readonly unknown[] | undefined]),
  ]
  for (const [theirs, ours] of pairs) {
    if (!theirs || !ours) continue // An absent section is not touched.
    const rows = new Map(theirs.map(row => [identity(row), JSON.stringify(row)]))
    for (const row of ours) {
      const other = rows.get(identity(row))
      if (other === undefined) onlyHere++
      else if (other !== JSON.stringify(row)) different++
    }
  }
  return { onlyHere, different }
}
export function getLocalCounts() { return getBackupCounts(collectBackupPayload()) }
