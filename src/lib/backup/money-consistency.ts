import type { Transaction, Wallet } from '@/lib/types'
import { BACKUP_STORAGE_KEYS, type BackupMoneyCollection } from './types'
import { isObject } from './inventory'

function ledger(transactions: Transaction[] = []) {
  const amounts = new Map<string, number>()
  for (const t of transactions) {
    if ((t.status && t.status !== 'completed') || !Number.isFinite(t.amount)) continue
    const id = t.walletId || 'default'
    amounts.set(id, (amounts.get(id) ?? 0) + Math.round(t.amount * 100) * (t.type === 'income' ? 1 : -1))
  }
  return amounts
}

// Reported balances contain opening cash not necessarily represented by a posting. Zero is a reported balance too.
export function normalizeMoneyCollection<T extends Partial<BackupMoneyCollection>>(money: T): T {
  const amounts = ledger(money.transactions)
  const wallets = [...(money.wallets ?? [])]
  const known = new Set(wallets.map(w => w.id))
  for (const [id, cents] of Array.from(amounts)) {
    if (!known.has(id)) wallets.push({ id, name: id === 'default' ? 'Cash' : `Recovered wallet ${id}`, type: 'cash',
      balance: cents / 100, currency: 'BDT', color: '#10b981', icon: '$', isDefault: wallets.length === 0 })
  }
  return wallets.length === known.size ? money : { ...money, wallets }
}

export function normalizeMergedMoneyCollection<T extends Partial<BackupMoneyCollection>>(merged: T, incoming: Partial<BackupMoneyCollection>, local: Partial<BackupMoneyCollection>): T {
  const localNet = ledger(local.transactions), sourceNet = ledger(incoming.transactions), mergedNet = ledger(merged.transactions)
  const localWallets = new Map(local.wallets?.map(w => [w.id, w]))
  const sourceWallets = new Map(incoming.wallets?.map(w => [w.id, w]))
  const normalized = normalizeMoneyCollection(merged)
  if (!normalized.wallets) return normalized
  return { ...normalized, wallets: normalized.wallets.map((w: Wallet) => {
    const original = localWallets.get(w.id) ?? sourceWallets.get(w.id)
    if (!original) return w
    if (!localWallets.has(w.id) && incoming.transactions === undefined) return { ...w, balance: original.balance }
    const originalNet = localWallets.has(w.id) ? localNet : sourceNet
    const delta = (mergedNet.get(w.id) ?? 0) - (originalNet.get(w.id) ?? 0)
    return { ...w, balance: delta === 0 ? original.balance : (Math.round(original.balance * 100) + delta) / 100 }
  }) }
}

export function repairPersistedMoneyConsistency(): boolean {
  try {
    const raw = localStorage.getItem(BACKUP_STORAGE_KEYS.money)
    if (!raw) return false
    const wrapper = JSON.parse(raw), state = wrapper?.state ?? wrapper
    if (!isObject(state) || !Array.isArray(state.transactions) || !Array.isArray(state.wallets)) return false
    const repaired = normalizeMoneyCollection(state as Partial<BackupMoneyCollection>)
    if (repaired === state) return false
    localStorage.setItem(BACKUP_STORAGE_KEYS.money, JSON.stringify('state' in wrapper ? { ...wrapper, state: repaired } : repaired))
    return true
  } catch { return false }
}
