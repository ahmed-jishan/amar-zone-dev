'use client'

import { useState } from 'react'
import { ArrowUpRight, Gem, ListChecks, RefreshCw, Search, ShoppingBasket, Star } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { BAJUS_PRICE_URL, DAM_REPORT_URL, formatDay, formatDhakaTime, formatMoney, formatRange, GRAMS_PER_VORI, METALS, METAL_IDS, PRODUCTS, PRODUCT_IDS, UNITS, type Language, type ProductId, type WatchId } from './catalog'
import { isOlderRetail, latestRetail, needsMetalReview, retailComparison } from './feed'
import { useMarketFeed, useMarketPreferences } from './useMarket'
import type { BasketEntry } from './basket'
import MarketBasket from './MarketBasket'
import JewelleryTools from './JewelleryTools'
import './market.css'

const PANELS = {
  essentials: { bn: 'নিত্যপণ্য', en: 'Essentials', icon: ShoppingBasket },
  metals: { bn: 'সোনা ও রুপা', en: 'Gold & silver', icon: Star },
  basket: { bn: 'কেনাকাটার তালিকা', en: 'Shopping list', icon: ListChecks },
  quotes: { bn: 'গয়নার কোটেশন', en: 'Jewellery quotes', icon: Gem },
} as const
const PANEL_IDS = Object.keys(PANELS) as (keyof typeof PANELS)[]

function SourceLink({ href, children }: { href: string; children: string }) {
  return <a className="market-source" href={href} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={15} aria-hidden="true" /></a>
}

function WatchButton({ label, active, lang, onClick, disabled }: { label: string; active: boolean; lang: Language; onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" className="market-watch" aria-label={`${lang === 'bn' ? 'পছন্দে রাখুন' : 'Watch'}: ${label}`} aria-pressed={active} disabled={disabled} onClick={onClick}>
      <Star size={19} fill={active ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  )
}

export default function MarketPage() {
  const bn = useSettingsStore(s => s.language === 'bn')
  const lang = bn ? 'bn' : 'en'
  const { preferences, ready, saveFailed, update } = useMarketPreferences()
  const { feed, state, now, refresh } = useMarketFeed()
  const [panel, setPanel] = useState<keyof typeof PANELS>('essentials')
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [selectionNotice, setSelectionNotice] = useState('')
  const markets = feed?.markets ?? []
  const market = markets.find(item => item.id === preferences.marketId)
  const marketLabel = (location: (typeof markets)[number]) => bn ? `${location.nameBn}, ${location.districtBn}` : `${location.nameEn}, ${location.districtEn}`
  const report = latestRetail(feed, market?.id ?? null)
  const oldReport = !!report && (state === 'saved' || isOlderRetail(report, now))
  const metals = feed?.metals
  const needsReview = !!metals && (state === 'saved' || needsMetalReview(metals, now))
  const products = PRODUCT_IDS.filter(id => (!favoritesOnly || preferences.favorites.includes(id)) &&
    `${PRODUCTS[id].bn} ${PRODUCTS[id].en}`.normalize('NFKC').toLowerCase().includes(query.normalize('NFKC').toLowerCase().trim()))
  const basketCount = Object.keys(preferences.basket).length
  const noRate = bn ? 'দর পাওয়া যায়নি' : 'Price unavailable'

  function watch(id: WatchId) {
    const favorites = preferences.favorites.includes(id)
      ? preferences.favorites.filter(current => current !== id) : [...preferences.favorites, id]
    update({ ...preferences, favorites })
  }

  function changeEntry(id: ProductId, entry: BasketEntry | null) {
    const basket = { ...preferences.basket }
    if (entry) basket[id] = entry
    else delete basket[id]
    update({ ...preferences, basket })
  }

  return (
    <div className="market-page">
      <header className="market-banner">
        <div className="market-masthead"><ShoppingBasket size={20} aria-hidden="true" />{bn ? 'বাংলাদেশ · টাকা (BDT)' : 'Bangladesh · BDT'}</div>
        <h1>{bn ? 'আজকের বাজার' : 'Market prices'}</h1>
        <p>{bn ? 'এলাকার খুচরা দর দেখুন, বাজারের বাজেট করুন, গয়নার কোটেশন মিলিয়ে নিন।' : 'Check local retail prices, plan your shopping budget and compare jewellery quotes.'}</p>
        <div className="market-network">
          <span role="status">
            {state === 'loading' ? (bn ? 'দর খোঁজা হচ্ছে…' : 'Checking for prices…')
              : state === 'saved' ? (bn ? 'নতুন তথ্য যাচাই হয়নি। শেষ সংরক্ষিত তথ্য দেখানো হচ্ছে।' : 'Could not verify an update. Showing the last saved report.')
              : state === 'unreachable' ? (bn ? 'দরের ফিড পাওয়া যাচ্ছে না।' : 'The price feed is unavailable.')
              : !feed?.retailReports.length && !metals ? (bn ? 'প্রকাশিত দরের ফিড এখনও সংযুক্ত নেই।' : 'No published price feed is connected yet.')
              : (bn ? 'উৎস ও তারিখ প্রতিটি প্রতিবেদনে দেওয়া আছে।' : 'Sources and dates are shown with each report.')}
          </span>
          <button type="button" className="market-button" onClick={refresh} disabled={state === 'loading'}><RefreshCw size={16} aria-hidden="true" />{bn ? 'আবার দেখুন' : 'Refresh prices'}</button>
        </div>
      </header>
      <nav className="market-tabs" aria-label={bn ? 'বাজারের বিভাগ' : 'Market sections'}>
        {PANEL_IDS.map(id => {
          const Icon = PANELS[id].icon
          return <button type="button" key={id} aria-pressed={id === panel} onClick={() => { setPanel(id); setSelectionNotice('') }}>
            <Icon size={17} aria-hidden="true" />{PANELS[id][lang]}
            {id === 'basket' && basketCount > 0 && <span className="market-count" aria-hidden="true">{basketCount.toLocaleString(bn ? 'bn-BD' : 'en-BD')}</span>}
          </button>
        })}
      </nav>
      {saveFailed && <p className="market-notice" role="alert">{bn ? 'এই ডিভাইসে পরিবর্তন সেভ হয়নি। পেজ বন্ধ করলে তা হারাতে পারে।' : 'Changes could not be saved on this device and may be lost when you leave.'}</p>}
      <span className="sr-only" role="status">{selectionNotice}</span>

      {panel === 'essentials' && <section className="market-panel" aria-labelledby="market-essentials">
        <div className="market-panel-head">
          <div><h2 id="market-essentials">{bn ? 'এলাকার খুচরা দর' : 'Local retail prices'}</h2><p>{bn ? 'দোকানের চূড়ান্ত মূল্য আলাদা হতে পারে।' : 'A shop may charge a different price.'}</p></div>
          <SourceLink href={report?.sourceUrl ?? DAM_REPORT_URL}>{bn ? 'কৃষি বিপণন অধিদপ্তর' : 'DAM source report'}</SourceLink>
        </div>
        <div className="market-controls">
          <label>{bn ? 'বাজার নির্বাচন করুন' : 'Choose a market'}
            <select className="market-input" disabled={!ready || !markets.length} value={market?.id ?? ''} onChange={e => update({ ...preferences, marketId: e.currentTarget.value || null })}>
              <option value="">{markets.length ? (bn ? 'একটি বাজার বেছে নিন' : 'Select a market') : (bn ? 'দরসহ বাজার যোগ হয়নি' : 'No market coverage yet')}</option>
              {markets.map(item => <option key={item.id} value={item.id}>{marketLabel(item)}</option>)}
            </select>
          </label>
          <label>{bn ? 'পণ্য খুঁজুন' : 'Find a product'}
            <span className="market-search"><Search size={17} aria-hidden="true" /><input className="market-input" type="search" value={query} maxLength={100} onChange={e => setQuery(e.currentTarget.value)} /></span>
          </label>
          <button type="button" className="market-button" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}><Star size={16} aria-hidden="true" />{bn ? 'শুধু পছন্দের' : 'Watchlist only'}</button>
        </div>
        {report ? <p className="market-notice">
          <span className="market-tag" data-older={oldReport}>{oldReport ? (bn ? 'আগের দর' : 'Older report') : (bn ? 'প্রকাশিত খুচরা দর' : 'Published retail prices')}</span>{' '}
          {bn ? 'দর নেওয়ার তারিখ:' : 'Observed on:'} <time dateTime={report.observedOn}>{formatDay(report.observedOn, lang)}</time>
        </p> : <p className="market-notice">{markets.length && !market ? (bn ? 'স্থানীয় দর দেখতে বাজার বেছে নিন।' : 'Select a market to see local prices.') :
          (bn ? 'এই মুহূর্তে যাচাইকৃত স্থানীয় দর নেই। মূল রিপোর্ট খুলুন বা তালিকায় নিজের দোকানের দর দিন।' : 'No verified local prices are available. Open the source report or enter your shop price in the shopping list.')}</p>}

        {!products.length && <p className="market-empty">{bn ? 'মিলে এমন কোনো পণ্য নেই।' : 'No matching products.'}</p>}
        <ul className="market-grid">
          {products.map(id => {
            const name = PRODUCTS[id][lang]
            const row = report?.prices.find(price => price.id === id)
            const inBasket = !!preferences.basket[id]
            const history = row && report ? ([7, 30] as const).flatMap(days => {
              const previous = retailComparison(feed, report, row, days)
              return previous ? [{ days, ...previous }] : []
            }) : []
            return (
              <li className="market-row" key={id}>
                <div className="market-row-head">
                  <div><h3>{name}</h3><p className="market-quote">{row ? <><strong>{formatRange(row.lowPaisa, row.highPaisa, lang)}</strong><span> / {UNITS[row.unit][lang]}</span></> : noRate}</p></div>
                  <WatchButton label={name} lang={lang} active={preferences.favorites.includes(id)} disabled={!ready} onClick={() => watch(id)} />
                </div>
                {!!history.length && <details className="market-history">
                  <summary>{bn ? 'আগের দরের তুলনা' : 'Compare previous prices'}</summary>
                  {history.map(({ days, price, report: prior }) => <p key={days}>
                    {bn ? `${days.toLocaleString('bn-BD')} দিন আগে:` : `${days} days earlier:`} {formatRange(price.lowPaisa, price.highPaisa, lang)}{' '}
                    <a className="market-source" href={prior.sourceUrl} target="_blank" rel="noopener noreferrer">{formatDay(prior.observedOn, lang)}</a>
                  </p>)}
                </details>}
                <button className="market-quiet" type="button" disabled={!ready} aria-label={`${inBasket ? (bn ? 'তালিকা দেখুন' : 'Open shopping list') : (bn ? 'তালিকায় যোগ করুন' : 'Add to shopping list')}: ${name}`} onClick={() => {
                  if (inBasket) { setSelectionNotice(''); setPanel('basket'); return }
                  changeEntry(id, { quantity: '1', unit: row?.unit ?? PRODUCTS[id].units[0], shopPrice: '' })
                  setSelectionNotice(bn ? `${name} তালিকায় যোগ হয়েছে।` : `${name} added to the shopping list.`)
                }}>{inBasket ? (bn ? 'তালিকায় আছে' : 'In your list') : (bn ? '+ তালিকায় যোগ' : '+ Add to list')}</button>
              </li>
            )
          })}
        </ul>
      </section>}

      {panel === 'metals' && <section className="market-panel" aria-labelledby="market-metals">
        <div className="market-panel-head">
          <div><h2 id="market-metals">{bn ? 'সোনা ও রুপার মূল দর' : 'Gold and silver base rates'}</h2><p>{bn ? 'বাংলাদেশের BAJUS দর। আন্তর্জাতিক স্পট রেট বা দোকানের চূড়ান্ত বিল নয়।' : 'BAJUS rates for Bangladesh, not international spot prices or final shop bills.'}</p></div>
          <SourceLink href={metals?.sourceUrl ?? BAJUS_PRICE_URL}>{bn ? 'BAJUS-এর মূল ঘোষণা' : 'BAJUS official prices'}</SourceLink>
        </div>
        <p className="market-notice">
          {!metals ? (bn ? 'অ্যাপে প্রকাশিত দর নেই। সর্বশেষ তালিকা দেখতে BAJUS খুলুন।' : 'No published rates in the app. Open BAJUS to see its latest list.') : <>
            <span className="market-tag" data-older={needsReview}>{needsReview ? (bn ? 'পুনরায় যাচাই দরকার' : 'Needs recheck') : (bn ? 'প্রকাশিত মূল দর' : 'Published base rates')}</span>{' '}
            {metals.effectiveOn ? <>{bn ? 'কার্যকর:' : 'Effective:'} <time dateTime={metals.effectiveOn}>{formatDay(metals.effectiveOn, lang)}</time>
              {metals.effectiveTime && <> · {metals.effectiveTime} {bn ? 'ঢাকা সময়' : 'Dhaka time'}</>}</> : (bn ? 'কার্যকর তারিখ উল্লেখ নেই।' : 'Effective date not stated.')}
            {' '}{bn ? 'উৎস মিলিয়ে দেখা হয়েছে:' : 'Source last checked:'} <time dateTime={metals.verifiedAt}>{formatDhakaTime(metals.verifiedAt, lang)}</time>
          </>}
        </p>
        <ul className="market-grid">
          {METAL_IDS.map(id => {
            const row = metals?.prices.find(rate => rate.id === id)
            const name = METALS[id][lang]
            return (
              <li className="market-row" key={id}>
                <div className="market-row-head">
                  <div><h3>{name}</h3><p className="market-quote">{row ? <><strong>{formatMoney(row.paisaPerGram, lang)}</strong>{bn ? ' / গ্রাম' : ' / gram'}</> : noRate}</p></div>
                  <WatchButton label={name} lang={lang} active={preferences.favorites.includes(id)} disabled={!ready} onClick={() => watch(id)} />
                </div>
                {row && <p className="market-row-note">{formatMoney(Math.round(row.paisaPerGram * GRAMS_PER_VORI), lang)} {bn ? '/ ভরি · গ্রাম থেকে রূপান্তর' : '/ vori · converted from grams'}</p>}
              </li>
            )
          })}
        </ul>
      </section>}

      {panel === 'basket' && <MarketBasket lang={lang} basket={preferences.basket} report={report} marketName={market && marketLabel(market)} previous={oldReport} onChange={changeEntry} onBrowse={() => setPanel('essentials')} />}
      <div hidden={panel !== 'quotes'}><JewelleryTools lang={lang} /></div>
    </div>
  )
}
