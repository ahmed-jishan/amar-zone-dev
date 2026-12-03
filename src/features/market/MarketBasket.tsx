import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { estimateBasket, type Basket, type BasketEntry } from './basket'
import { BUILT_IN_PRODUCTS, formatDay, formatDhakaTime, formatRange, UNITS, type CatalogProduct, type Language, type ProductId } from './catalog'
import type { RetailReport } from './feed'

export default function MarketBasket({ lang, basket, report, marketName, previous, catalog, onChange, onBrowse }: {
  lang: Language
  basket: Basket
  report: RetailReport | null
  marketName: string | undefined
  previous: boolean
  catalog?: CatalogProduct[]
  onChange: (id: ProductId, entry: BasketEntry | null) => void
  onBrowse: () => void
}) {
  const bn = lang === 'bn'
  const { lines, lowPaisa, highPaisa, priced, personal, missing } = estimateBasket(basket, report?.prices ?? [])
  const products = new Map([...BUILT_IN_PRODUCTS, ...(catalog ?? [])].map(product => [product.id, product]))
  const count = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-BD')
  const status = {
    'invalid-quantity': bn ? 'এই এককে সঠিক পরিমাণ দিন।' : 'Enter a valid quantity for this unit.',
    'invalid-price': bn ? 'দোকানের সঠিক একক দর দিন, অথবা ঘরটি খালি করুন।' : 'Enter a valid shop price per unit, or clear the field.',
    missing: bn ? 'এই এককে দর নেই। দোকানের দর লিখতে পারেন।' : 'No price for this unit. You can enter your own shop price.',
    personal: bn ? 'নিজের দোকানের দর' : 'Your shop price',
    published: bn ? 'প্রকাশিত খুচরা দর থেকে' : 'From published retail prices',
  }

  return (
    <section className="market-panel" aria-labelledby="market-basket">
      <div className="market-panel-head">
        <div><h2 id="market-basket">{bn ? 'কেনাকাটার বাজেট' : 'Shopping budget'}</h2><p>{bn ? 'পরিমাণ দিন। নিজের দোকানের দর লিখলে সেটি শুধু এই হিসাবেই ব্যবহার হবে।' : 'Enter quantities. A shop price you enter is used only in this estimate.'}</p></div>
        <button type="button" className="market-button" onClick={onBrowse}>{bn ? 'পণ্য যোগ করুন' : 'Add products'}</button>
      </div>
      {!!lines.length && <div className="market-total" aria-live="polite">
        <div>
          <p>{missing ? (bn ? 'আংশিক হিসাব' : 'Incomplete estimate') : (bn ? 'আনুমানিক মোট' : 'Estimated total')}</p>
          <strong>{priced ? formatRange(lowPaisa, highPaisa, lang) : (bn ? 'এখনও দর নেই' : 'No prices yet')}</strong>
          <p>{bn ? `${count(priced)}/${count(lines.length)} পণ্যের হিসাব${personal ? `; ${count(personal)}টি নিজের দর` : ''}` : `${priced}/${lines.length} items priced${personal ? `; ${personal} using your prices` : ''}`}</p>
        </div>
        {priced > personal && report && <p>{bn ? 'প্রকাশিত দরের উৎস:' : 'Published prices:'} <span>{marketName}</span>{' '}
          <a className="market-source" href={report.sourceUrl} target="_blank" rel="noopener noreferrer">{report.observedAt ? formatDhakaTime(report.observedAt, lang) : formatDay(report.observedOn, lang)}{previous && (bn ? ' (আগের দর)' : ' (older report)')}</a>
        </p>}
      </div>}
      {!lines.length && <p className="market-empty">{bn ? 'তালিকা খালি। নিত্যপণ্য থেকে নিয়মিত কেনা পণ্য যোগ করুন।' : 'Your list is empty. Start with an item you buy regularly.'}</p>}
      <ul className="market-stack">
        {lines.map(({ id, entry, status: rowStatus, low, high }) => {
          const product = products.get(id)
          const name = product?.[lang] ?? id
          const allowedUnits = product?.units ?? []
          const units = allowedUnits.includes(entry.unit) ? allowedUnits : [entry.unit, ...allowedUnits]
          return <li key={id} className="market-row market-basket-row">
            <div className="market-row-head">
              <h3>{name}</h3>
              <button type="button" className="market-quiet" aria-label={`${bn ? 'তালিকা থেকে বাদ দিন' : 'Remove'}: ${name}`} onClick={() => onChange(id, null)}>{bn ? 'বাদ দিন' : 'Remove'}</button>
            </div>
            <div className="market-fields">
              <label>{bn ? 'পরিমাণ' : 'Quantity'}
                <input className="market-input" inputMode="decimal" value={entry.quantity} maxLength={16} aria-invalid={rowStatus === 'invalid-quantity'} onChange={e => onChange(id, { ...entry, quantity: e.currentTarget.value })} />
              </label>
              <label>{bn ? 'একক' : 'Unit'}
                <select className="market-input" value={entry.unit} onChange={e => {
                  const unit = allowedUnits.find(unit => unit === e.currentTarget.value)
                  if (unit && unit !== entry.unit) onChange(id, { ...entry, unit, shopPrice: '' })
                }}>
                  {units.map(unit => <option key={unit} value={unit}>{UNITS[unit][lang]}</option>)}
                </select>
              </label>
              <label>{bn ? 'নিজের দোকানের একক দর (৳)' : 'Your shop price per unit (BDT)'}
                <input className="market-input" inputMode="decimal" placeholder={bn ? 'ঐচ্ছিক' : 'Optional'} maxLength={16} value={entry.shopPrice} aria-invalid={rowStatus === 'invalid-price'} onChange={e => onChange(id, { ...entry, shopPrice: e.currentTarget.value })} />
              </label>
            </div>
            <p className="market-row-note">{status[rowStatus]}{(rowStatus === 'published' || rowStatus === 'personal') && <> · <strong>{formatRange(low, high, lang)}</strong></>}</p>
          </li>
        })}
      </ul>
      {!!lines.length && <div className="market-footnote">
        <p>{bn ? 'একক বদলালে নিজের লেখা দর মুছে যাবে। এই হিসাব Money-তে খরচ হিসেবে যোগ হয় না।' : 'Changing a unit clears your entered price. This estimate does not write to Money.'}</p>
        <Link className="market-source" href="/money/?action=expense" prefetch={false}>{bn ? 'কেনার পরে আসল খরচ লিখুন' : 'Log actual spending after purchase'} <ArrowRight size={15} aria-hidden="true" /></Link>
      </div>}
    </section>
  )
}
