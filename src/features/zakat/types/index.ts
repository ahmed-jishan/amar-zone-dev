// ── Zakat Types, Constants & Pure Calculation Engine ──

/* ═══════════════════════════════════════════════
   ISLAMIC ZAKAT CONSTANTS
   ═══════════════════════════════════════════════ */

/** Gold Nisab threshold in grams (87.48g = 20 mithqal / 87.48g according to Hanafi) */
export const GOLD_NISAB_GRAMS = 87.48

/** Silver Nisab threshold in grams (612.36g = 200 dirhams / 612.36g) */
export const SILVER_NISAB_GRAMS = 612.36

/** Zakat rate: 2.5% = 1/40 */
export const ZAKAT_RATE = 0.025

/* ═══════════════════════════════════════════════
   TRADITIONAL UNIT CONVERSIONS
   ═══════════════════════════════════════════════ */

/** 1 Vori = 11.664 grams (standard in Bangladesh & South Asia) */
export const GRAMS_PER_VORI = 11.664

/** 1 Tola = 11.664 grams (standard in Bangladesh & South Asia) */
export const GRAMS_PER_TOLA = 11.664

/** Gold Nisab in Vori: 87.48 / 11.664 = 7.5 vori */
export const GOLD_NISAB_VORI = 7.5

/** Silver Nisab in Vori: 612.36 / 11.664 = 52.5 vori */
export const SILVER_NISAB_VORI = 52.5

/** Gold Nisab in Tola: 87.48 / 11.664 = 7.5 tola */
export const GOLD_NISAB_TOLA = 7.5

/** Silver Nisab in Tola: 612.36 / 11.664 = 52.5 tola */
export const SILVER_NISAB_TOLA = 52.5

/* ═══════════════════════════════════════════════
   CACHE CONSTANTS
   ═══════════════════════════════════════════════ */

/** How long market data is considered fresh (5 minutes) */
export const MARKET_CACHE_TTL_MS = 5 * 60 * 1000
export const MARKET_FX_TTL_MS = 48 * 60 * 60 * 1000

/** localStorage keys */
export const STORAGE_KEYS = {
  ZAKAT_PREFERENCES: 'az-zakat-prefs',
  MARKET_CACHE: 'az-zakat-market-cache',
} as const

/* ═══════════════════════════════════════════════
   TYPES
   ═══════════════════════════════════════════════ */

export type NisabMethod = 'gold' | 'silver'

export type MarketMode = 'manual' | 'live'

export type WeightUnit = 'gram' | 'vori' | 'tola'

export interface MarketCacheData {
  goldPrice: number
  silverPrice: number
  timestamp: number
  provider?: 'gold-api'
  metalsAsOf?: number
  exchangeAsOf?: number
}

export interface MarketQuote extends MarketCacheData { source: 'live' | 'cached' | 'delayed' }

export function marketQuoteFreshUntil({ timestamp, metalsAsOf, exchangeAsOf }: MarketCacheData): number {
  // FX is a daily observation, unlike the spot feed.
  return Math.min(Math.min(timestamp, metalsAsOf ?? timestamp) + MARKET_CACHE_TTL_MS,
    (exchangeAsOf ?? timestamp) + MARKET_FX_TTL_MS)
}

/** All user input fields for the Zakat calculator */
export interface ZakatInputs {
  // Market
  nisabMethod: NisabMethod
  marketMode: MarketMode
  manualGoldPrice: number
  manualSilverPrice: number

  // Cash & Savings
  cashInHand: number
  bankBalance: number
  mobileBanking: number
  otherSavings: number

  // Gold
  goldWeight: number
  goldPurity: number         // 18, 21, 22, 24 (karat)
  goldUnit: WeightUnit       // gram, vori, or tola

  // Silver
  silverWeight: number
  silverUnit: WeightUnit     // gram, vori, or tola

  // Business Assets
  inventoryValue: number
  saleableStock: number
  businessCash: number

  // Liabilities
  shortTermDebt: number
  outstandingPayments: number
  otherLiabilities: number
}

/** Results computed from the calculation engine */
export interface ZakatResults {
  goldPricePerGram: number
  silverPricePerGram: number
  goldNisabThreshold: number
  silverNisabThreshold: number
  selectedNisabThreshold: number
  totalCashSavings: number
  goldValue: number
  silverValue: number
  totalBusinessAssets: number
  totalAssets: number
  totalLiabilities: number
  netWealth: number
  isEligible: boolean
  zakatDue: number
  canEstimate: boolean
  calculationSource: 'manual' | MarketQuote['source'] | 'unavailable'
}

/* ═══════════════════════════════════════════════
   UNIT CONVERSION HELPERS
   ═══════════════════════════════════════════════ */

/** Convert weight from any unit to grams */
export function toGrams(weight: number, unit: WeightUnit): number {
  const w = Number.isFinite(weight) ? Math.max(0, weight) : 0
  switch (unit) {
    case 'vori': return w * GRAMS_PER_VORI
    case 'tola': return w * GRAMS_PER_TOLA
    default: return w
  }
}

/** Convert grams to a display unit */
export function fromGrams(grams: number, unit: WeightUnit): number {
  const g = Number.isFinite(grams) ? Math.max(0, grams) : 0
  switch (unit) {
    case 'vori': return g / GRAMS_PER_VORI
    case 'tola': return g / GRAMS_PER_TOLA
    default: return g
  }
}

/** Get unit suffix string */
export function unitSuffix(unit: WeightUnit): string {
  switch (unit) {
    case 'vori': return 'ভরি'
    case 'tola': return 'তোলা'
    default: return 'g'
  }
}

/** Get unit full name */
export function unitName(unit: WeightUnit): string {
  switch (unit) {
    case 'vori': return 'Vori (ভরি)'
    case 'tola': return 'Tola (তোলা)'
    default: return 'Gram'
  }
}

/* ═══════════════════════════════════════════════
   PURE CALCULATION ENGINE
   All functions are deterministic — no side effects
   ═══════════════════════════════════════════════ */

/** Reject malformed amounts as a whole instead of stripping their punctuation. */
export function parseZakatNumber(text: string, suffix?: string, prefix = ''): number | null {
  let raw = text.trim().replace(/[\u09e6-\u09ef]/g, d => String(d.charCodeAt(0) - 0x9e6))
  if (prefix && raw.startsWith(prefix)) raw = raw.slice(prefix.length).trimStart()
  if (suffix && raw.endsWith(suffix)) raw = raw.slice(0, -suffix.length).trimEnd()
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d*)?|\.\d+)$/.test(raw)) return null
  const value = Number(raw.replace(/,/g, ''))
  return Number.isFinite(value) && value <= Number.MAX_SAFE_INTEGER ? value : null
}

/** Calculate Gold Nisab threshold */
export function calculateGoldNisab(goldPricePerGram: number): number {
  return GOLD_NISAB_GRAMS * Math.max(0, goldPricePerGram)
}

/** Calculate Silver Nisab threshold */
export function calculateSilverNisab(silverPricePerGram: number): number {
  return SILVER_NISAB_GRAMS * Math.max(0, silverPricePerGram)
}

/** Calculate gold value based on weight, unit, and purity */
export function calculateGoldValue(
  weight: number,
  purityKarat: number,
  pricePerGram: number,
  unit: WeightUnit = 'gram',
): number {
  const grams = toGrams(weight, unit)
  const p = Math.max(0, Math.min(24, purityKarat)) / 24
  const pr = Math.max(0, pricePerGram)
  return grams * p * pr
}

/** Calculate silver value based on weight and unit */
export function calculateSilverValue(
  weight: number,
  pricePerGram: number,
  unit: WeightUnit = 'gram',
): number {
  const grams = toGrams(weight, unit)
  return grams * Math.max(0, pricePerGram)
}

/** Calculate total assets from all categories */
export function calculateTotalAssets(inputs: ZakatInputs, goldPrice: number, silverPrice: number): number {
  const cashSavings =
    inputs.cashInHand + inputs.bankBalance + inputs.mobileBanking + inputs.otherSavings
  const goldVal = calculateGoldValue(inputs.goldWeight, inputs.goldPurity, goldPrice, inputs.goldUnit)
  const silverVal = calculateSilverValue(inputs.silverWeight, silverPrice, inputs.silverUnit)
  const business = inputs.inventoryValue + inputs.saleableStock + inputs.businessCash
  return Math.max(0, cashSavings + goldVal + silverVal + business)
}

/** Calculate net wealth after liabilities */
export function calculateNetWealth(totalAssets: number, totalLiabilities: number): number {
  return Math.max(0, totalAssets - Math.max(0, totalLiabilities))
}

/** Determine if wealth meets Nisab threshold */
export function isWealthEligible(netWealth: number, nisabThreshold: number): boolean {
  return Number.isFinite(netWealth) && Number.isFinite(nisabThreshold) && nisabThreshold > 0
    && (netWealth >= nisabThreshold || nisabThreshold - netWealth <= Number.EPSILON * nisabThreshold * 2)
}

/** Calculate Zakat due (2.5% of net wealth if eligible) */
export function calculateZakatDue(netWealth: number, nisabThreshold: number): number {
  if (!isWealthEligible(netWealth, nisabThreshold)) return 0
  return netWealth * ZAKAT_RATE
}

/** Main calculation: takes inputs + current prices → full results */
export function computeZakat(
  inputs: ZakatInputs,
  quote: MarketQuote | null,
): ZakatResults {
  const manual = inputs.marketMode === 'manual'
  const gold = manual ? inputs.manualGoldPrice : quote?.goldPrice
  const silver = manual ? inputs.manualSilverPrice : quote?.silverPrice
  const goldPrice = gold && Number.isFinite(gold) && gold > 0 ? gold : 0
  const silverPrice = silver && Number.isFinite(silver) && silver > 0 ? silver : 0

  const goldNisab = calculateGoldNisab(goldPrice)
  const silverNisab = calculateSilverNisab(silverPrice)
  const selectedNisab = inputs.nisabMethod === 'gold' ? goldNisab : silverNisab

  const cashSavings =
    inputs.cashInHand + inputs.bankBalance + inputs.mobileBanking + inputs.otherSavings
  const goldVal = calculateGoldValue(inputs.goldWeight, inputs.goldPurity, goldPrice, inputs.goldUnit)
  const silverVal = calculateSilverValue(inputs.silverWeight, silverPrice, inputs.silverUnit)
  const businessAssets = inputs.inventoryValue + inputs.saleableStock + inputs.businessCash
  const totalAssets = cashSavings + goldVal + silverVal + businessAssets
  const totalLiabs = inputs.shortTermDebt + inputs.outstandingPayments + inputs.otherLiabilities
  const netWealth = calculateNetWealth(totalAssets, totalLiabs)
  const canEstimate = Number.isFinite(netWealth) && Number.isFinite(selectedNisab) && selectedNisab > 0
    && (inputs.goldWeight === 0 || goldPrice > 0) && (inputs.silverWeight === 0 || silverPrice > 0)
    && Object.values(inputs).every(v => typeof v !== 'number' || (Number.isFinite(v) && v >= 0))
  const eligible = canEstimate && isWealthEligible(netWealth, selectedNisab)

  return {
    goldPricePerGram: goldPrice,
    silverPricePerGram: silverPrice,
    goldNisabThreshold: goldNisab,
    silverNisabThreshold: silverNisab,
    selectedNisabThreshold: selectedNisab,
    totalCashSavings: cashSavings,
    goldValue: goldVal,
    silverValue: silverVal,
    totalBusinessAssets: businessAssets,
    totalAssets,
    totalLiabilities: totalLiabs,
    netWealth,
    isEligible: eligible,
    zakatDue: eligible ? calculateZakatDue(netWealth, selectedNisab) : 0,
    canEstimate,
    calculationSource: manual ? 'manual' : quote && goldPrice && silverPrice ? quote.source : 'unavailable',
  }
}

/** Default empty inputs */
export const DEFAULT_ZAKAT_INPUTS: ZakatInputs = {
  nisabMethod: 'silver',
  marketMode: 'manual',
  manualGoldPrice: 0,
  manualSilverPrice: 0,
  cashInHand: 0,
  bankBalance: 0,
  mobileBanking: 0,
  otherSavings: 0,
  goldWeight: 0,
  goldPurity: 24,
  goldUnit: 'vori',
  silverWeight: 0,
  silverUnit: 'vori',
  inventoryValue: 0,
  saleableStock: 0,
  businessCash: 0,
  shortTermDebt: 0,
  outstandingPayments: 0,
  otherLiabilities: 0,
}

export const ZAKAT_INPUT_KEYS = Object.keys(DEFAULT_ZAKAT_INPUTS) as (keyof ZakatInputs)[]

export function validZakatInputValue(key: string, value: unknown): boolean {
  switch (key) {
    case 'marketMode': return value === 'manual' || value === 'live'
    case 'nisabMethod': return value === 'gold' || value === 'silver'
    case 'goldUnit': case 'silverUnit': return value === 'gram' || value === 'vori' || value === 'tola'
    case 'goldPurity': return typeof value === 'number' && value > 0 && value <= 24
    default: return Object.prototype.hasOwnProperty.call(DEFAULT_ZAKAT_INPUTS, key)
      && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
  }
}

/** Format number to BDT currency string */
export function formatBDT(amount: number): string {
  return Number.isFinite(amount) ? '৳' + amount.toLocaleString('en-BD', { maximumFractionDigits: 2 }) : 'Unavailable'
}

export function priceSourceLabel(source: ZakatResults['calculationSource'], bn = false) {
  if (bn) return { live: 'অনলাইনের বাজারদর', delayed: 'উৎসের পুরোনো বাজারদর', cached: 'সংরক্ষিত বাজারদর', manual: 'নিজে দেওয়া দাম (বাজারে যাচাই করা নয়)',
    unavailable: 'বাজারদর পাওয়া যায়নি' }[source]
  return { live: 'Online market rates', delayed: 'Older quotes from the market provider', cached: 'Cached market rates', manual: 'Manual rates (not market-verified)',
    unavailable: 'Market rates unavailable' }[source]
}
