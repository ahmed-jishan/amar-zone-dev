import { scaledDecimal } from './basket'
import { MAX_PRICE_PAISA } from './catalog'

export interface JewelleryBill {
  weight: string
  rate: string
  making: string
  tax: string
  stone: string
}

export function estimateJewelleryBill(bill: JewelleryBill) {
  const weight = scaledDecimal(bill.weight, 3, 1_000_000)
  const rate = scaledDecimal(bill.rate, 2, MAX_PRICE_PAISA)
  const making = scaledDecimal(bill.making, 2, MAX_PRICE_PAISA, true)
  const tax = scaledDecimal(bill.tax, 2, MAX_PRICE_PAISA, true)
  const stone = scaledDecimal(bill.stone, 2, MAX_PRICE_PAISA, true)
  if (weight === null || rate === null || making === null || tax === null || stone === null) return null
  const metalPaisa = Math.round(weight * rate / 1000)
  return { metalPaisa, totalPaisa: metalPaisa + making + tax + stone }
}

export const DIAMOND_CUTS = {
  excellent: { bn: 'এক্সেলেন্ট', en: 'Excellent' },
  'very-good': { bn: 'ভেরি গুড', en: 'Very good' },
  good: { bn: 'গুড', en: 'Good' },
  fair: { bn: 'ফেয়ার', en: 'Fair' },
  poor: { bn: 'পুওর', en: 'Poor' },
} as const
export const DIAMOND_COLORS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('')
export const DIAMOND_CLARITIES = ['FL', 'IF', 'VVS1', 'VVS2', 'VS1', 'VS2', 'SI1', 'SI2', 'I1', 'I2', 'I3']

export interface DiamondQuote {
  origin: string
  carat: string
  cut: string
  color: string
  clarity: string
  price: string
}

export function compareDiamondQuotes(a: DiamondQuote, b: DiamondQuote) {
  const complete = (quote: DiamondQuote) => {
    const carat = scaledDecimal(quote.carat, 3, 100_000)
    const price = scaledDecimal(quote.price, 2, MAX_PRICE_PAISA)
    if ((quote.origin !== 'natural' && quote.origin !== 'lab') || !Object.prototype.hasOwnProperty.call(DIAMOND_CUTS, quote.cut)
      || !DIAMOND_COLORS.includes(quote.color) || !DIAMOND_CLARITIES.includes(quote.clarity) || carat === null || price === null) return null
    return { ...quote, carat, price }
  }
  const first = complete(a), second = complete(b)
  if (!first || !second) return { status: 'incomplete' } as const
  if (first.origin !== second.origin || first.carat !== second.carat || first.cut !== second.cut
    || first.color !== second.color || first.clarity !== second.clarity) return { status: 'different' } as const
  return { status: 'comparable', differencePaisa: Math.abs(first.price - second.price), lower: first.price < second.price ? 'A' : first.price > second.price ? 'B' : null } as const
}
