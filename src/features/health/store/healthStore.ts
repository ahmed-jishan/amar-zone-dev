import { create } from 'zustand'
import { BMI_CATEGORIES, assessBMI, type BMIRecord } from '../types'

const STORAGE_KEY = 'az-health'
export const BMI_HISTORY_READ_ERROR = 'BMI history could not be read. Existing records have not been overwritten.'

function loadHistory(): BMIRecord[] | null {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const rows: unknown = raw === null ? [] : JSON.parse(raw)
    const ids = new Set<string>()
    // Match the backup shape without applying today's input limits to archived measurements.
    if (!Array.isArray(rows) || !rows.every(r => {
      if (!r || typeof r.id !== 'string' || !r.id.trim() || ids.has(r.id) || !BMI_CATEGORIES.includes(r.category)
        || !Number.isFinite(r.bmi) || !Number.isFinite(r.weightKg) || !Number.isFinite(r.heightCm) || !Number.isFinite(r.date)) return false
      ids.add(r.id)
      return true
    })) return null
    return rows
  } catch { return null }
}

interface HealthState {
  history: BMIRecord[]
  storageError: string | null
  calculateAndSave: (weightKg: number, heightCm: number) => BMIRecord | null
  clearHistory: () => boolean
}

const initialHistory = loadHistory()
export const useHealthStore = create<HealthState>((set, get) => {
  function commit(history: BMIRecord[]) {
    if (get().storageError === BMI_HISTORY_READ_ERROR) return false
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history)) } catch {
      set({ storageError: 'Could not save BMI history to this device.' })
      return false
    }
    set({ history, storageError: null })
    return true
  }
  return {
    history: initialHistory ?? [], storageError: initialHistory ? null : BMI_HISTORY_READ_ERROR,
    calculateAndSave: (weightKg, heightCm) => {
      const result = assessBMI(weightKg, heightCm)
      if (!result) return null
      const date = Date.now()
      const record = { id: `bmi_${date}_${Math.random().toString(36).slice(2)}`, weightKg, heightCm, ...result, date }
      if (!commit([record, ...get().history])) return null
      return record
    },
    clearHistory: () => commit([]),
  }
})

if (typeof window !== 'undefined') {
  const reload = () => {
    const history = loadHistory()
    useHealthStore.setState(history ? { history, storageError: null } : { storageError: BMI_HISTORY_READ_ERROR })
  }
  window.addEventListener('selfsync:data-refreshed', reload)
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) reload() })
}
