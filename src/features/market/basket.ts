import { isBuiltInProduct, isProduct, MAX_PRICE_PAISA, PRODUCT_IDS, type ProductId, type Unit } from './catalog'
import type { RetailPrice } from './feed'

export interface BasketEntry {
  quantity: string
  unit: Unit
  shopPrice: string
}

export type Basket = Partial<Record<ProductId, BasketEntry>>

export const COUNT_UNITS: Partial<Record<Unit, number>> = { piece: 1, four: 4, dozen: 12 }

export function scaledDecimal(raw: string, places: number, maximum: number, allowZero = false): number | null {
  const normalized = raw.trim().replace(/[\u09e6-\u09ef]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
  const match = /^(\d{0,10})(?:\.(\d{0,3}))?$/.exec(normalized)
  if (!match) return null
  const [, whole, fraction = ''] = match
  if ((!whole && !fraction) || fraction.length > places) return null
  const value = Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0'))
  return value >= (allowZero ? 0 : 1) && value <= maximum ? value : null
}

export function estimateBasket(basket: Basket, prices: RetailPrice[]) {
  let lowPaisa = 0
  let highPaisa = 0
  let priced = 0
  let personal = 0
  const ids = [...PRODUCT_IDS, ...Object.keys(basket).filter((id): id is ProductId => isProduct(id) && !isBuiltInProduct(id))]
  const byProduct = new Map(prices.map(price => [price.id, price]))
  const lines = ids.flatMap(id => {
    if (!Object.prototype.hasOwnProperty.call(basket, id)) return []
    const entry = basket[id]
    if (!entry) return []
    const quantity = scaledDecimal(entry.quantity, 3, 1_000_000)
    const pack = COUNT_UNITS[entry.unit]
    const official = byProduct.get(id)
    const officialPack = official && COUNT_UNITS[official.unit]
    const hasPersonal = !!entry.shopPrice.trim()
    const manual = hasPersonal ? scaledDecimal(entry.shopPrice, 2, MAX_PRICE_PAISA) : null

    let low = 0
    let high = 0
    let status: 'invalid-quantity' | 'invalid-price' | 'missing' | 'personal' | 'published'
    if (quantity === null || (pack && quantity * pack % 1000 !== 0)) {
      status = 'invalid-quantity'
    } else if (hasPersonal) {
      status = manual === null ? 'invalid-price' : 'personal'
      if (manual !== null) {
        low = Math.round(quantity * manual / 1000)
        high = low
      }
    } else if (official && (official.unit === entry.unit || (pack && officialPack))) {
      status = 'published'
      // Convert exact counts only. A kilogram and a litre cannot substitute for one another.
      const numerator = pack && officialPack ? quantity * pack / 1000 : quantity
      const divisor = pack && officialPack ? officialPack : 1000
      low = Math.floor(numerator * official.lowPaisa / divisor)
      high = Math.ceil(numerator * official.highPaisa / divisor)
    } else {
      status = 'missing'
    }
    if (status === 'personal' || status === 'published') {
      priced++
      if (status === 'personal') personal++
      lowPaisa += low
      highPaisa += high
    }
    return [{ id, entry, status, low, high }]
  })
  return { lines, lowPaisa, highPaisa, priced, personal, missing: lines.length - priced }
}
