import { create } from 'zustand'
import { computeZakat, DEFAULT_ZAKAT_INPUTS, fromGrams, STORAGE_KEYS, toGrams, validZakatInputValue, ZAKAT_INPUT_KEYS,
  type ZakatInputs, type ZakatResults, type MarketQuote, type WeightUnit } from '../types'
import { fetchMarketPrices, getCachedPrices } from '../services/marketApi'

const READ_ERROR = 'Could not read the saved Zakat draft. It has not been overwritten.'
const prefsKey = STORAGE_KEYS.ZAKAT_PREFERENCES

function loadInputs(): ZakatInputs | null {
  if (typeof window === 'undefined') return DEFAULT_ZAKAT_INPUTS
  try {
    const raw = localStorage.getItem(prefsKey)
    if (raw === null) return { ...DEFAULT_ZAKAT_INPUTS }
    const saved = JSON.parse(raw)
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null
    // Earlier versions saved just the method, mode and two manual prices in the same object.
    const inputs: ZakatInputs = { ...DEFAULT_ZAKAT_INPUTS, ...saved }
    return ZAKAT_INPUT_KEYS.every(key => validZakatInputValue(key, inputs[key])) ? inputs : null
  } catch { return null }
}

export interface ZakatStoreState {
  inputs: ZakatInputs
  results: ZakatResults
  quote: MarketQuote | null
  isLiveLoading: boolean
  storageError: string | null
  reloadRevision: number
  currentStep: number
  setNisabMethod: (value: ZakatInputs['nisabMethod']) => boolean
  setMarketMode: (value: ZakatInputs['marketMode']) => boolean
  setManualGoldPrice: (n: number) => boolean
  setManualSilverPrice: (n: number) => boolean
  setCashField: (key: 'cashInHand' | 'bankBalance' | 'mobileBanking' | 'otherSavings', n: number) => boolean
  setGoldWeight: (n: number) => boolean
  setGoldPurity: (n: number) => boolean
  setGoldUnit: (unit: WeightUnit) => boolean
  setSilverWeight: (n: number) => boolean
  setSilverUnit: (unit: WeightUnit) => boolean
  setBusinessField: (key: 'inventoryValue' | 'saleableStock' | 'businessCash', n: number) => boolean
  setLiabilityField: (key: 'shortTermDebt' | 'outstandingPayments' | 'otherLiabilities', n: number) => boolean
  refreshMarket: (force?: boolean) => Promise<void>
  expireMarketQuote: (expectedQuote: MarketQuote) => void
  stopMarketRefresh: () => void
  setCurrentStep: (step: number) => void
  goNext: () => void
  goBack: () => void
}

let pending: AbortController | null = null
function cancelMarketRequest() {
  pending?.abort()
  pending = null
}
function asCachedQuote(quote: MarketQuote | null): MarketQuote | null {
  return quote && quote.source !== 'cached' ? { ...quote, source: 'cached' } : quote
}

export const useZakatStore = create<ZakatStoreState>((set, get) => {
  const saved = loadInputs()
  const initial = saved ?? DEFAULT_ZAKAT_INPUTS
  const quote = getCachedPrices()
  function update(patch: Partial<ZakatInputs>) {
    const state = get()
    if (state.storageError === READ_ERROR || !Object.entries(patch).every(([k, v]) => validZakatInputValue(k, v))) return false
    const inputs = { ...state.inputs, ...patch }
    try { localStorage.setItem(prefsKey, JSON.stringify(inputs)) } catch {
      set({ storageError: 'Could not save changes to the Zakat draft on this device.' })
      return false
    }
    const modeChanged = inputs.marketMode !== state.inputs.marketMode
    if (modeChanged) cancelMarketRequest()
    const quote = modeChanged ? asCachedQuote(state.quote) ?? getCachedPrices() : state.quote
    set({ inputs, quote, results: computeZakat(inputs, quote), storageError: null, isLiveLoading: modeChanged ? false : state.isLiveLoading })
    return true
  }
  function setUnit(metal: 'gold' | 'silver', unit: WeightUnit) {
    const inputs = get().inputs
    const current = inputs[`${metal}Unit`]
    return update(unit === current ? { [`${metal}Unit`]: unit } : { [`${metal}Unit`]: unit,
      [`${metal}Weight`]: fromGrams(toGrams(inputs[`${metal}Weight`], current), unit) })
  }
  return {
    inputs: initial, results: computeZakat(initial, quote), quote, currentStep: 0, isLiveLoading: false, reloadRevision: 0,
    storageError: saved ? null : READ_ERROR,
    setNisabMethod: nisabMethod => update({ nisabMethod }),
    setMarketMode: marketMode => update({ marketMode }),
    setManualGoldPrice: manualGoldPrice => update({ manualGoldPrice }), setManualSilverPrice: manualSilverPrice => update({ manualSilverPrice }),
    setCashField: (key, n) => update({ [key]: n }), setBusinessField: (key, n) => update({ [key]: n }),
    setLiabilityField: (key, n) => update({ [key]: n }), setGoldWeight: goldWeight => update({ goldWeight }),
    setGoldPurity: goldPurity => update({ goldPurity }), setSilverWeight: silverWeight => update({ silverWeight }),
    setGoldUnit: unit => setUnit('gold', unit), setSilverUnit: unit => setUnit('silver', unit),
    refreshMarket: async (force = false) => {
      const state = get()
      if (state.inputs.marketMode !== 'live' || state.isLiveLoading || state.storageError === READ_ERROR) return
      const request = new AbortController()
      pending = request
      set({ isLiveLoading: true })
      const next = await fetchMarketPrices(force, request.signal)
      if (pending !== request) return
      pending = null
      const { inputs, quote } = get()
      const estimate = next ?? asCachedQuote(quote)
      set({ quote: estimate, results: computeZakat(inputs, estimate), isLiveLoading: false })
    },
    expireMarketQuote: expectedQuote => {
      const { inputs, quote } = get()
      if (quote !== expectedQuote || quote.source !== 'live') return
      const cached = asCachedQuote(quote)
      set({ quote: cached, results: computeZakat(inputs, cached) })
    },
    stopMarketRefresh: () => {
      cancelMarketRequest()
      const { inputs, quote, isLiveLoading } = get()
      const cached = asCachedQuote(quote) ?? getCachedPrices()
      if (cached !== quote || isLiveLoading) set({ quote: cached, results: computeZakat(inputs, cached), isLiveLoading: false })
    },
    setCurrentStep: step => { if (Number.isInteger(step)) set({ currentStep: Math.max(0, Math.min(7, step)) }) },
    goNext: () => get().setCurrentStep(get().currentStep + 1), goBack: () => get().setCurrentStep(get().currentStep - 1),
  }
})

if (typeof window !== 'undefined') {
  const reload = () => {
    cancelMarketRequest()
    const state = useZakatStore.getState()
    const saved = loadInputs()
    const inputs = saved ?? state.inputs
    const quote = getCachedPrices()
    useZakatStore.setState({ inputs, quote, results: computeZakat(inputs, quote), storageError: saved ? null : READ_ERROR,
      isLiveLoading: false, reloadRevision: state.reloadRevision + 1 })
  }
  window.addEventListener('selfsync:data-refreshed', reload)
  window.addEventListener('storage', event => {
    if (event.key === prefsKey || event.key === null) reload()
    if (event.key === STORAGE_KEYS.MARKET_CACHE) {
      const { inputs } = useZakatStore.getState()
      const quote = getCachedPrices()
      useZakatStore.setState({ quote, results: computeZakat(inputs, quote) })
    }
  })
}
