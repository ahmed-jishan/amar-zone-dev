import { create } from 'zustand'
import { BMIRecord, assessBMI } from '../types'

const STORAGE_KEY = 'az-health'
const READ_ERROR = 'BMI history could not be read. Existing records have not been overwritten.'

function loadHistory(): BMIRecord[] | null {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const rows: unknown = raw === null ? [] : JSON.parse(raw)
    return Array.isArray(rows) && rows.every(r => r && typeof r.id === 'string' && Number.isFinite(r.bmi)) ? rows : null
  } catch { return null }
}

interface HealthState {
  history: BMIRecord[]
  storageError: string | null
  weightKg: number
  heightCm: number
  calculateAndSave: (weightKg: number, heightCm: number) => BMIRecord | null
  clearHistory: () => void
}

const initialHistory = loadHistory()
export const useHealthStore = create<HealthState>((set, get) => {
  function commit(history: BMIRecord[]) {
    if (get().storageError === READ_ERROR) return false
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history)) } catch {
      set({ storageError: 'Could not save BMI history to this device.' })
      return false
    }
    set({ history, storageError: null })
    return true
  }
  return {
    history: initialHistory ?? [], storageError: initialHistory ? null : READ_ERROR,
    weightKg: 70, heightCm: 175,
    calculateAndSave: (weightKg, heightCm) => {
      const result = assessBMI(weightKg, heightCm)
      if (!result) return null
      const date = Date.now()
      const record = { id: `bmi_${date}_${Math.random().toString(36).slice(2)}`, weightKg, heightCm, ...result, date }
      if (!commit([record, ...get().history])) return null
      set({ weightKg, heightCm })
      return record
    },
    clearHistory: () => { commit([]) },
  }
})

if (typeof window !== 'undefined') {
  const reload = () => {
    const history = loadHistory()
    useHealthStore.setState(history ? { history, storageError: null } : { storageError: READ_ERROR })
  }
  window.addEventListener('selfsync:data-refreshed', reload)
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY || event.key === null) reload() })
}
