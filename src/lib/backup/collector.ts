import type { BackupPayload, BackupCounts, ModuleSelection } from './types'
import { inventory, isObject, object, putField, unwrap, type Binding, type Fields } from './inventory'

export function readBinding(b: Binding, raw: string) {
  let stored: unknown
  try { stored = b.text ? raw : JSON.parse(raw) } catch { throw new Error(`Unreadable local store: ${b.key}`) }
  const state = unwrap(b, stored)
  const value = b.stateField ? object(state, b.key)[b.stateField] : state
  const portable = b.parse(value, b.key)
  if (b.module !== 'settings' && isObject(value) && Object.keys(value).length && isObject(portable) && !Object.keys(portable).length) {
    throw new Error(`No recognized data in local store: ${b.key}`)
  }
  return { stored, state, value, portable }
}

export function collectBackupPayload(selected?: ModuleSelection): BackupPayload {
  const data: Fields = {}
  for (const b of inventory) {
    if (selected && selected[b.module] !== true) continue
    const raw = localStorage.getItem(b.key)
    if (raw === null) continue
    const { portable, value } = readBinding(b, raw)
    if (b.module === 'namaz' && !b.field && selected && selected.prefs !== true && isObject(portable)) delete portable.settings
    if (b.module === 'notes' && Array.isArray(value) && value.length && !(portable as unknown[]).length) continue
    if (b.module === 'settings' && isObject(portable) && !Object.keys(portable).length) continue
    putField(data, b, portable)
  }
  return data as BackupPayload
}

export function getBackupCounts(payload: BackupPayload): BackupCounts {
  const m = payload.money
  const days = new Map<string, Set<string>>()
  function mark(date: string, name: string, status: string) {
    const prayers = days.get(date) ?? new Set<string>()
    if (status !== 'pending') prayers.add(name.toLowerCase())
    else prayers.delete(name.toLowerCase())
    days.set(date, prayers)
  }
  for (const day of payload.namaz?.records ?? []) {
    days.set(day.date, new Set())
    for (const [name, status] of Object.entries(day.prayers)) mark(day.date, name, status)
  }
  for (const [date, log] of Object.entries(payload.namaz?.logs ?? {})) {
    if (!days.has(date)) days.set(date, new Set())
    for (const [name, entry] of Object.entries(log)) mark(date, name, entry.status)
  }
  return {
    tasks: payload.tasks?.tasks?.length ?? 0, transactions: m?.transactions?.length ?? 0, loans: m?.loans?.length ?? 0,
    budgets: m?.budgets?.length ?? 0, savingsGoals: m?.savingsGoals?.length ?? 0, wallets: m?.wallets?.length ?? 0,
    subscriptions: m?.subscriptions?.length ?? 0, insights: m?.insights?.length ?? 0, assets: m?.assets?.length ?? 0,
    categoryLimits: m?.categoryLimits?.length ?? 0, recurringTemplates: m?.recurringTemplates?.length ?? 0,
    namazDays: days.size, namazRecords: Array.from(days.values()).reduce((n, d) => n + d.size, 0),
    notes: payload.notes?.notes.length ?? 0, bmiRecords: payload.health?.bmiRecords.length ?? 0,
    tasbih: payload.namazExtras?.tasbihData?.length ?? 0,
  }
}

export function getTotalAmount(payload: BackupPayload): number {
  return (payload.money?.transactions ?? []).reduce((sum, t) => t.status && t.status !== 'completed' ? sum : sum + (t.type === 'income' ? t.amount : -t.amount), 0)
}
