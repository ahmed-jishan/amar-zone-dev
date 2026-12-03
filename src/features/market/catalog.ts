export const DAM_REPORT_URL = 'https://market.dam.gov.bd/market_daily_price_report'
export const BAJUS_PRICE_URL = 'https://www.bajus.org/gold-price'
export const GRAMS_PER_VORI = 11.664
export const MAX_PRICE_PAISA = 1_000_000_000

export const UNITS = {
  kg: { bn: 'কেজি', en: 'kg' },
  litre: { bn: 'লিটার', en: 'litre' },
  piece: { bn: 'টি', en: 'piece' },
  four: { bn: 'হালি (৪টি)', en: '4 pieces' },
  dozen: { bn: 'ডজন', en: 'dozen' },
} as const

export type Unit = keyof typeof UNITS

export const PRODUCTS = {
  'rice-aman-medium': { bn: 'আমন চাল (মাঝারি)', en: 'Aman rice (medium)', units: ['kg'] },
  'rice-boro-coarse': { bn: 'বোরো চাল (মোটা)', en: 'Boro rice (coarse)', units: ['kg'] },
  'mung-dal': { bn: 'মুগ ডাল', en: 'Mung dal', units: ['kg'] },
  'wheat-flour-packaged': { bn: 'আটা (প্যাকেটজাত)', en: 'Wheat flour (packaged)', units: ['kg'] },
  'soybean-oil': { bn: 'সয়াবিন তেল', en: 'Soybean oil', units: ['litre', 'kg'] },
  'farm-eggs-red': { bn: 'ফার্মের ডিম (লাল)', en: 'Farm eggs (brown)', units: ['dozen', 'four', 'piece'] },
  potato: { bn: 'আলু', en: 'Potatoes', units: ['kg'] },
  'onion-local': { bn: 'দেশি পেঁয়াজ', en: 'Local onions', units: ['kg'] },
  'garlic-local': { bn: 'দেশি রসুন', en: 'Local garlic', units: ['kg'] },
  'green-chilli': { bn: 'কাঁচা মরিচ', en: 'Green chillies', units: ['kg'] },
  'farm-chicken': { bn: 'খামারের মুরগি', en: 'Farm chicken', units: ['kg'] },
  beef: { bn: 'গরুর মাংস', en: 'Beef', units: ['kg'] },
  'sugar-local': { bn: 'দেশি চিনি', en: 'Local sugar', units: ['kg'] },
  'salt-iodized-packaged': { bn: 'আয়োডিনযুক্ত লবণ (প্যাকেটজাত)', en: 'Iodized salt (packaged)', units: ['kg'] },
} as const satisfies Record<string, { bn: string; en: string; units: readonly Unit[] }>

export const METALS = {
  'gold-22': { bn: 'সোনা · ২২ ক্যারেট', en: 'Gold · 22 karat' },
  'gold-21': { bn: 'সোনা · ২১ ক্যারেট', en: 'Gold · 21 karat' },
  'gold-18': { bn: 'সোনা · ১৮ ক্যারেট', en: 'Gold · 18 karat' },
  'gold-traditional': { bn: 'সোনা · সনাতন', en: 'Gold · traditional' },
  'silver-22': { bn: 'রুপা · ২২ ক্যারেট', en: 'Silver · 22 karat' },
  'silver-21': { bn: 'রুপা · ২১ ক্যারেট', en: 'Silver · 21 karat' },
  'silver-18': { bn: 'রুপা · ১৮ ক্যারেট', en: 'Silver · 18 karat' },
  'silver-traditional': { bn: 'রুপা · সনাতন', en: 'Silver · traditional' },
} as const

export type ProductId = keyof typeof PRODUCTS
export type MetalId = keyof typeof METALS
export type WatchId = ProductId | MetalId
export type Language = 'bn' | 'en'

export const PRODUCT_IDS = Object.keys(PRODUCTS) as ProductId[]
export const METAL_IDS = Object.keys(METALS) as MetalId[]

export const isProduct = (value: unknown): value is ProductId => typeof value === 'string' && Object.prototype.hasOwnProperty.call(PRODUCTS, value)
export const isMetal = (value: unknown): value is MetalId => typeof value === 'string' && Object.prototype.hasOwnProperty.call(METALS, value)
export const validUnit = (id: ProductId, unit: unknown): unit is Unit => (PRODUCTS[id].units as readonly unknown[]).includes(unit)

const dayParts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' })

export function dhakaDay(now: number) {
  const parts = dayParts.formatToParts(now)
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}

export function formatDay(date: string, lang: Language) {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))
}

export function formatDhakaTime(instant: string, lang: Language) {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-BD', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Dhaka',
  }).format(new Date(instant))
}

const money = {
  bn: new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 }),
}

export const formatMoney = (paisa: number, lang: Language) => `৳${money[lang].format(paisa / 100)}`
export function formatRange(low: number, high: number, lang: Language) {
  return low === high ? formatMoney(low, lang) : `${formatMoney(low, lang)}–${formatMoney(high, lang)}`
}
