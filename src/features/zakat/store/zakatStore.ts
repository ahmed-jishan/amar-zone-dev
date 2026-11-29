import { create } from 'zustand'
import { computeZakat, DEFAULT_ZAKAT_INPUTS, fromGrams, STORAGE_KEYS, toGrams,
  type ZakatInputs, type ZakatResults, type MarketQuote, type WeightUnit } from '../types'
import { fetchMarketPrices, getCachedPrices } from '../services/marketApi'

const READ_ERROR = 'Could not read the saved Zakat draft. It has not been overwritten.'
const prefsKey = STORAGE_KEYS.ZAKAT_PREFERENCES

function validField(key: keyof ZakatInputs, value: unknown) {
  switch (key) {
    case 'marketMode': return value === 'manual' || value === 'live'
    case 'nisabMethod': return value === 'gold' || value === 'silver'
    case 'goldUnit': case 'silverUnit': return value === 'gram' || value === 'vori' || value === 'tola'
    case 'goldPurity': return typeof value === 'number' && value > 0 && value <= 24
    default: return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
  }
}

function loadInputs(): ZakatInputs | null {
  if (typeof window === 'undefined') return DEFAULT_ZAKAT_INPUTS
  try {
    const raw = localStorage.getItem(prefsKey)
    if (raw === null) return { ...DEFAULT_ZAKAT_INPUTS }
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null
    // Earlier versions saved just the method, mode and two manual prices in the same object.
    const inputs = { ...DEFAULT_ZAKAT_INPUTS, ...saved }
    return (Object.keys(DEFAULT_ZAKAT_INPUTS) as (keyof ZakatInputs)[]).every(key => validField(key, inputs[key])) ? inputs : null
  } catch { return null }
}

export interface ZakatStoreState {
  inputs: ZakatInputs
  results: ZakatResults
  quote: MarketQuote | null
  isLiveLoading: boolean
  storageError: string | null
  currentStep: number
  setNisabMethod: (value: ZakatInputs['nisabMethod']) => void
  setMarketMode: (value: ZakatInputs['marketMode']) => void
  setManualGoldPrice: (n: number) => void
  setManualSilverPrice: (n: number) => void
  setCashField: (key: 'cashInHand' | 'bankBalance' | 'mobileBanking' | 'otherSavings', n: number) => void
  setGoldWeight: (n: number) => void
  setGoldPurity: (n: number) => void
  setGoldUnit: (unit: WeightUnit) => void
  setSilverWeight: (n: number) => void
  setSilverUnit: (unit: WeightUnit) => void
  setBusinessField: (key: 'inventoryValue' | 'saleableStock' | 'businessCash', n: number) => void
  setLiabilityField: (key: 'shortTermDebt' | 'outstandingPayments' | 'otherLiabilities', n: number) => void
  refreshMarket: (force?: boolean) => Promise<void>
  markMarketCached: () => void
  setCurrentStep: (step: number) => void
  goNext: () => void
  goBack: () => void
}

let pending: AbortController | null = null
function cancelMarketRequest() {
  pending?.abort()
  pending = null
}
export const useZakatStore = create<ZakatStoreState>((set, get) => {
  const saved = loadInputs()
  const initial = saved ?? DEFAULT_ZAKAT_INPUTS
  const quote = getCachedPrices()
  function update(patch: Partial<ZakatInputs>) {
    if (get().storageError === READ_ERROR || !Object.entries(patch).every(([k, v]) => validField(k as keyof ZakatInputs, v))) return
    const inputs = { ...get().inputs, ...patch }
    try { localStorage.setItem(prefsKey, JSON.stringify(inputs)) } catch {
      set({ storageError: 'Could not save changes to the Zakat draft on this device.' })
      return
    }
    set({ inputs, results: computeZakat(inputs, get().quote), storageError: null })
  }
  function setUnit(metal: 'gold' | 'silver', unit: WeightUnit) {
    const inputs = get().inputs
    const current = inputs[`${metal}Unit`]
    if (unit !== current) update({ [`${metal}Unit`]: unit,
      [`${metal}Weight`]: fromGrams(toGrams(inputs[`${metal}Weight`], current), unit) })
  }
  return {
    inputs: initial, results: computeZakat(initial, quote), quote, currentStep: 0, isLiveLoading: false,
    storageError: saved ? null : READ_ERROR,
    setNisabMethod: nisabMethod => update({ nisabMethod }),
    setMarketMode: marketMode => {
      if (marketMode === get().inputs.marketMode) return
      get().markMarketCached()
      update({ marketMode })
    },
    setManualGoldPrice: manualGoldPrice => update({ manualGoldPrice }), setManualSilverPrice: manualSilverPrice => update({ manualSilverPrice }),
    setCashField: (key, n) => update({ [key]: n }), setBusinessField: (key, n) => update({ [key]: n }),
    setLiabilityField: (key, n) => update({ [key]: n }), setGoldWeight: goldWeight => update({ goldWeight }),
    setGoldPurity: goldPurity => update({ goldPurity }), setSilverWeight: silverWeight => update({ silverWeight }),
    setGoldUnit: unit => setUnit('gold', unit), setSilverUnit: unit => setUnit('silver', unit),
    refreshMarket: async (force = false) => {
      if (get().inputs.marketMode !== 'live' || get().isLiveLoading) return
      const request = new AbortController()
      pending = request
      set({ isLiveLoading: true })
      let next = await fetchMarketPrices(force, request.signal)
      if (pending !== request) return
      pending = null
      const last = get().quote
      if (!next && last) next = { ...last, source: 'cached' }
      set({ quote: next, results: computeZakat(get().inputs, next), isLiveLoading: false })
    },
    markMarketCached: () => {
      cancelMarketRequest()
      const last = get().quote
      const next = last ? { ...last, source: 'cached' as const } : getCachedPrices()
      set({ quote: next, results: computeZakat(get().inputs, next), isLiveLoading: false })
    },
    setCurrentStep: step => { if (Number.isInteger(step)) set({ currentStep: Math.max(0, Math.min(7, step)) }) },
    goNext: () => get().setCurrentStep(get().currentStep + 1), goBack: () => get().setCurrentStep(get().currentStep - 1),
  }
})

if (typeof window !== 'undefined') {
  const reload = () => {
    cancelMarketRequest()
    const inputs = loadInputs()
    const quote = getCachedPrices()
    useZakatStore.setState(inputs ? { inputs, quote, results: computeZakat(inputs, quote), storageError: null, isLiveLoading: false }
      : { storageError: READ_ERROR, isLiveLoading: false })
  }
  window.addEventListener('selfsync:data-refreshed', reload)
  window.addEventListener('storage', event => { if (event.key === prefsKey || event.key === STORAGE_KEYS.MARKET_CACHE || event.key === null) reload() })
}
