'use client'

import { useState, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpDown, ArrowUpRight, ImageOff, Plus } from 'lucide-react'
import { formatDay, formatDhakaTime, formatRange, PRODUCTS, UNITS, type CatalogProduct, type Language } from './catalog'
import { previousRetailComparison, retailComparison, type MarketFeed, type RetailPrice, type RetailReport } from './feed'

export function reportStamp(report: RetailReport, lang: Language) {
  return report.observedAt ? formatDhakaTime(report.observedAt, lang) : formatDay(report.observedOn, lang)
}

function ProductImage({ product, lang }: { product: CatalogProduct; lang: Language }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null)
  const [failedIllustration, setFailedIllustration] = useState(false)
  const publisherPhoto = product.imageUrl && product.imageUrl !== failedPhoto ? product.imageUrl : null
  const illustration = Object.prototype.hasOwnProperty.call(PRODUCTS, product.id) ? product.id : 'generic'
  const source = publisherPhoto || (failedIllustration ? null : `/market-images/${illustration}.svg`)
  const bn = lang === 'bn'
  const caption = !source ? (bn ? 'ছবি পাওয়া যায়নি' : 'Image unavailable') : publisherPhoto
    ? (bn ? 'প্রকাশকের ছবি' : 'Publisher image') : (bn ? 'পণ্যের চিত্রায়ণ' : 'Product illustration')

  return <figure className="market-product-image">
    {source ? (
      // eslint-disable-next-line @next/next/no-img-element -- Validated publisher URLs must work in the static Android export.
      <img src={source} alt="" width={320} height={240} loading="lazy" decoding="async" referrerPolicy="no-referrer"
        crossOrigin={source.startsWith('https://') ? 'anonymous' : undefined} onError={() => publisherPhoto ? setFailedPhoto(publisherPhoto) : setFailedIllustration(true)} />
    ) : <div className="market-image-fallback"><ImageOff size={28} aria-hidden="true" /></div>}
    <figcaption>{caption}</figcaption>
  </figure>
}

function changeDirection(row: RetailPrice, prior: RetailPrice) {
  const low = row.lowPaisa - prior.lowPaisa, high = row.highPaisa - prior.highPaisa
  if (low === 0 && high === 0) return null
  if (low >= 0 && high >= 0) return 'up'
  if (low <= 0 && high <= 0) return 'down'
  return 'range'
}

export default function MarketProductCard({ product, category, lang, report, row, feed, priorFeed, favorite, addLabel, ready, inBasket, onInclude }: {
  product: CatalogProduct; category?: string; lang: Language; report: RetailReport | null; row?: RetailPrice
  feed: MarketFeed | null; priorFeed: MarketFeed | null; favorite: ReactNode; addLabel: string; ready: boolean
  inBasket: boolean; onInclude: () => void
}) {
  const bn = lang === 'bn'
  const name = product[lang]
  const previous = row && report ? previousRetailComparison(feed, report, row, priorFeed) : null
  const move = row && previous ? changeDirection(row, previous.price) : null
  const history = row && report ? ([7, 30] as const).flatMap(days => {
    const older = retailComparison(feed, report, row, days)
    return older ? [{ entry: older, label: bn ? `${days.toLocaleString('bn-BD')} দিন আগে:` : `${days} days earlier:` }] : []
  }) : []
  if (previous && !history.some(({ entry }) => entry.report.observedOn === previous.report.observedOn && entry.report.observedAt === previous.report.observedAt)) {
    history.unshift({ entry: previous, label: bn ? 'আগের তুলনীয় দর:' : 'Previous comparable price:' })
  }
  const TrendIcon = move === 'up' ? ArrowUpRight : move === 'down' ? ArrowDownRight : ArrowUpDown
  const moveText = move === 'up' ? (bn ? 'দর বেড়েছে' : 'Price rose') : move === 'down' ? (bn ? 'দর কমেছে' : 'Price fell') : (bn ? 'দরের সীমা বদলেছে' : 'Price range changed')

  return <li className="market-row market-product">
    <ProductImage product={product} lang={lang} />
    <div className="market-product-body">
      <div className="market-row-head">
        <div className="market-product-text">
          {category && <p className="market-product-category">{category}</p>}
          <h3 dir="auto">{name}</h3>
        </div>
        {favorite}
      </div>
      <p className="market-quote">{row ? <><strong>{formatRange(row.lowPaisa, row.highPaisa, lang)}</strong><span> / {UNITS[row.unit][lang]}</span></> : (bn ? 'দর পাওয়া যায়নি' : 'Price unavailable')}</p>
      {move && <span className="market-move" data-move={move}><TrendIcon size={15} aria-hidden="true" />{moveText}</span>}
      {!!history.length && <details className="market-history">
        <summary>{bn ? 'আগের দরের তুলনা' : 'Compare previous prices'}</summary>
        {history.map(({ entry, label }) => <p key={label}>
          {label} {formatRange(entry.price.lowPaisa, entry.price.highPaisa, lang)}{' '}
          <a className="market-source" href={entry.report.sourceUrl} target="_blank" rel="noopener noreferrer">{reportStamp(entry.report, lang)}</a>
        </p>)}
      </details>}
      <button className="market-product-add" type="button" disabled={!ready} aria-label={`${addLabel}: ${name}`} onClick={onInclude}>
        {!inBasket && <Plus size={16} aria-hidden="true" />}{inBasket ? (bn ? 'কেনাকাটার তালিকায় আছে' : 'In your list') : (bn ? 'তালিকায় যোগ করুন' : 'Add to list')}
      </button>
    </div>
  </li>
}
