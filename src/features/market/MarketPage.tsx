'use client'

import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Gem, ListChecks, RefreshCw, Search, ShoppingBasket, Star, Store } from 'lucide-react'
import ShellTabRow from '@/components/shared/ShellTabRow'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { BAJUS_PRICE_URL, DAM_REPORT_URL, formatDay, formatDhakaTime, formatMoney, GRAMS_PER_VORI, isMetal, METALS, METAL_IDS, type Language, type ProductId, type WatchId } from './catalog'
import { isDamSource, isOlderRetail, latestRetail, marketCatalog, needsMetalReview } from './feed'
import { useMarketFeed, useMarketPreferences } from './useMarket'
import type { BasketEntry } from './basket'
import MarketBasket from './MarketBasket'
import MarketProductCard, { reportStamp } from './MarketProductCard'
import JewelleryTools from './JewelleryTools'
import './market.css'

const PANELS = {
  essentials: { bn: 'নিত্যপণ্য', en: 'Essentials', shortBn: 'পণ্য', shortEn: 'Goods', icon: ShoppingBasket },
  metals: { bn: 'সোনা ও রুপা', en: 'Gold & silver', shortBn: 'ধাতু', shortEn: 'Metals', icon: Star },
  basket: { bn: 'কেনাকাটার তালিকা', en: 'Shopping list', shortBn: 'তালিকা', shortEn: 'List', icon: ListChecks },
  quotes: { bn: 'গয়নার কোটেশন', en: 'Jewellery quotes', shortBn: 'গয়না', shortEn: 'Quotes', icon: Gem },
} as const
const PANEL_IDS = Object.keys(PANELS) as (keyof typeof PANELS)[]
const PAGE_SIZE = 24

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
  const { feed, state, now, refresh, checking, checkedAt, priorFeed } = useMarketFeed()
  const [panel, setPanel] = useState<keyof typeof PANELS>('essentials')
  const page = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [pricedOnly, setPricedOnly] = useState(false)
  const [category, setCategory] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [selectionNotice, setSelectionNotice] = useState('')
  const markets = feed?.markets ?? []
  const market = markets.find(item => item.id === preferences.marketId)
  const marketLabel = (location: (typeof markets)[number]) => bn ? `${location.nameBn}, ${location.districtBn}` : `${location.nameEn}, ${location.districtEn}`
  const report = latestRetail(feed, market?.id ?? null)
  const oldReport = !!report && (state === 'saved' || isOlderRetail(report, now))
  const metals = feed?.metals
  const needsReview = !!metals && (state === 'saved' || needsMetalReview(metals, now))
  const { products, categories } = useMemo(() => marketCatalog(feed), [feed])
  const prices = useMemo(() => new Map(report?.prices.map(row => [row.id, row])), [report])
  const categoryNames = useMemo(() => new Map(categories.map(entry => [entry.id, entry])), [categories])
  const activeCategory = category && categoryNames.has(category) ? category : null
  const notListed = useMemo(() => {
    if (!favoritesOnly) return []
    const current = new Set(products.map(product => product.id))
    return preferences.favorites.filter(id => !isMetal(id) && !current.has(id))
  }, [favoritesOnly, preferences.favorites, products])
  const matching = useMemo(() => {
    const needle = query.normalize('NFKC').toLowerCase().trim()
    const marked = new Set(preferences.favorites)
    return products.filter(product => (!activeCategory || product.categoryId === activeCategory) && (!favoritesOnly || marked.has(product.id)) &&
      (!pricedOnly || prices.has(product.id)) && `${product.bn} ${product.en}`.normalize('NFKC').toLowerCase().includes(needle))
      .sort((a, b) => Number(prices.has(b.id)) - Number(prices.has(a.id)))
  }, [activeCategory, favoritesOnly, preferences.favorites, pricedOnly, prices, products, query])
  const visible = matching.slice(0, limit)
  const basketCount = Object.keys(preferences.basket).length
  const noRate = bn ? 'দর পাওয়া যায়নি' : 'Price unavailable'
  const published = Boolean(feed?.publishedAt)
  const noCoverage = state === 'ready' && !published && markets.length === 0
  const number = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-BD')
  const retailSource = report?.sourceUrl ?? DAM_REPORT_URL
  const sourceLabel = isDamSource(retailSource) ? (bn ? 'কৃষি বিপণন অধিদপ্তর' : 'DAM source report') : (bn ? 'প্রকাশকের প্রতিবেদন' : 'Publisher report')

  function chooseCategory(id: string | null) { setCategory(id); setLimit(PAGE_SIZE) }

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

  function openPanel(next: keyof typeof PANELS) {
    if (next !== panel) page.current?.closest('.shell-content')?.scrollTo({ top: 0 })
    setSelectionNotice('')
    setPanel(next)
  }

  return (
    <div className="market-scene"><div className="market-page" ref={page}>
      <ShellTabRow className="market-tabs" aria-label={bn ? 'বাজারের বিভাগ' : 'Market sections'}>
        {PANEL_IDS.map(id => {
          const Icon = PANELS[id].icon
          return <button type="button" key={id} aria-label={PANELS[id][lang]} aria-pressed={id === panel} onClick={() => openPanel(id)}>
            <Icon size={17} aria-hidden="true" /><span>{bn ? PANELS[id].shortBn : PANELS[id].shortEn}</span>
            {id === 'basket' && basketCount > 0 && <span className="market-count" aria-hidden="true">{basketCount.toLocaleString(bn ? 'bn-BD' : 'en-BD')}</span>}
          </button>
        })}
      </ShellTabRow>
      <header className="market-banner">
        <div className="market-masthead"><Store size={18} aria-hidden="true" />{bn ? 'বাংলাদেশ · খুচরা বাজার' : 'Bangladesh · retail prices'}</div>
        <h1>{bn ? 'আজকের বাজার' : 'Market prices'}</h1>
        <p>{bn ? 'এলাকার প্রকাশিত দর, পণ্যের ছবি ও কেনাকাটার তালিকা এক জায়গায়।' : 'Browse published local prices, products and your shopping list in one place.'}</p>
        <div className="market-network">
          <div className="market-network-copy">
          <span role="status">
            {state === 'loading' ? (bn ? 'দর খোঁজা হচ্ছে…' : 'Checking for prices…')
              : state === 'saved' ? (bn ? 'নতুন তথ্য যাচাই হয়নি। শেষ সংরক্ষিত তথ্য দেখানো হচ্ছে।' : 'Could not verify an update. Showing the last saved report.')
              : state === 'unreachable' ? (bn ? 'দরের ফিড পাওয়া যাচ্ছে না।' : 'The price feed is unavailable.')
              : !feed?.retailReports.length && !metals ? (bn ? 'প্রকাশিত দরের ফিড এখনও সংযুক্ত নেই।' : 'No published price feed is connected yet.')
              : (bn ? 'উৎস ও তারিখ প্রতিটি প্রতিবেদনে দেওয়া আছে।' : 'Sources and dates are shown with each report.')}
          </span>
          {published && <p>{bn ? 'পেজ খোলা ও অনলাইনে থাকলে সাধারণত প্রতি ৫ মিনিটে ফিড মিলিয়ে দেখা হয়।' : 'Checks normally run every 5 minutes while this page is open and online.'}</p>}
          {checkedAt != null && published && <p>{bn ? 'অ্যাপ শেষ মিলিয়েছে:' : 'App last checked:'} <time dateTime={new Date(checkedAt).toISOString()}>{formatDhakaTime(new Date(checkedAt).toISOString(), lang)}</time></p>}
          </div>
          <button type="button" className="market-button" onClick={refresh} disabled={checking} aria-busy={checking}><RefreshCw size={16} aria-hidden="true" />{bn ? 'আবার দেখুন' : 'Refresh prices'}</button>
        </div>
      </header>
      {saveFailed && <p className="market-notice" role="alert">{bn ? 'এই ডিভাইসে পরিবর্তন সেভ হয়নি। পেজ বন্ধ করলে তা হারাতে পারে।' : 'Changes could not be saved on this device and may be lost when you leave.'}</p>}
      <span className="sr-only" role="status">{selectionNotice}</span>

      {panel === 'essentials' && <section className="market-panel" aria-labelledby="market-essentials">
        <div className="market-panel-head">
          <div><h2 id="market-essentials">{bn ? 'এলাকার খুচরা দর' : 'Local retail prices'}</h2><p>{noCoverage
            ? (bn ? 'মূল রিপোর্ট খুলুন বা কেনাকাটার তালিকায় দোকানের দর লিখুন।' : 'Open the source report or enter a shop price in your list.')
            : (bn ? 'প্রকাশিত দর দোকানের মজুত বা চূড়ান্ত দাম নিশ্চিত করে না।' : 'Published prices do not confirm a shop’s stock or checkout price.')}</p></div>
          <SourceLink href={retailSource}>{sourceLabel}</SourceLink>
        </div>
        <div className="market-filter-bar">
          <div className="market-controls">
          {!!markets.length && <label>{bn ? 'বাজার নির্বাচন করুন' : 'Choose a market'}
            <select className="market-input" disabled={!ready || !markets.length} value={market?.id ?? ''} onChange={e => { update({ ...preferences, marketId: e.currentTarget.value || null }); setLimit(PAGE_SIZE) }}>
              <option value="">{markets.length ? (bn ? 'একটি বাজার বেছে নিন' : 'Select a market') : (bn ? 'দরসহ বাজার যোগ হয়নি' : 'No market coverage yet')}</option>
              {markets.map(item => <option key={item.id} value={item.id}>{marketLabel(item)}</option>)}
            </select>
          </label>}
          <label>{bn ? 'পণ্য খুঁজুন' : 'Find a product'}
            <span className="market-search"><Search size={17} aria-hidden="true" /><input className="market-input" type="search" value={query} maxLength={100} onChange={e => { setQuery(e.currentTarget.value); setLimit(PAGE_SIZE) }} /></span>
          </label>
          </div>
          {categories.length <= 8 ? <div className="market-category-list" role="group" aria-label={bn ? 'পণ্যের ক্যাটাগরি' : 'Product categories'}>
            <button type="button" className="market-category" aria-pressed={!activeCategory} onClick={() => chooseCategory(null)}>{bn ? 'সব পণ্য' : 'All products'}</button>
            {categories.map(item => <button type="button" className="market-category" key={item.id} aria-pressed={activeCategory === item.id} onClick={() => chooseCategory(item.id)}>{item[lang]}</button>)}
          </div> : <label className="market-category-field">{bn ? 'পণ্যের ক্যাটাগরি' : 'Product categories'}
            <select className="market-input" value={activeCategory ?? ''} onChange={e => chooseCategory(e.currentTarget.value || null)}>
              <option value="">{bn ? 'সব পণ্য' : 'All products'}</option>{categories.map(item => <option key={item.id} value={item.id}>{item[lang]}</option>)}
            </select>
          </label>}
          <details className="market-extra-filters">
            <summary>{bn ? 'দেখার ফিল্টার' : 'Display filters'}{(favoritesOnly || pricedOnly) && (bn ? ' · চালু' : ' · active')}</summary>
            <div className="market-filter-switches">
            <button type="button" className="market-button" aria-pressed={favoritesOnly} onClick={() => { setFavoritesOnly(!favoritesOnly); setLimit(PAGE_SIZE) }}><Star size={16} aria-hidden="true" />{bn ? 'শুধু পছন্দের' : 'Watchlist only'}</button>
            <button type="button" className="market-button" aria-pressed={pricedOnly} onClick={() => { setPricedOnly(!pricedOnly); setLimit(PAGE_SIZE) }}>{bn ? 'শুধু প্রকাশিত দর' : 'Reported prices only'}</button>
            </div>
          </details>
        </div>
        {report ? <p className="market-notice">
          <span className="market-tag" data-older={oldReport}>{oldReport ? (bn ? 'আগের দর' : 'Older report') : (bn ? 'প্রকাশিত খুচরা দর' : 'Published retail prices')}</span>{' '}
          {bn ? 'দর নেওয়ার সময়:' : 'Observed on:'} <time dateTime={report.observedAt ?? report.observedOn}>{reportStamp(report, lang)}</time>
        </p> : !noCoverage && <p className="market-notice">{markets.length && !market ? (bn ? 'স্থানীয় দর দেখতে বাজার বেছে নিন।' : 'Select a market to see local prices.') :
          (bn ? 'এই মুহূর্তে যাচাইকৃত স্থানীয় দর নেই। মূল রিপোর্ট খুলুন বা তালিকায় নিজের দোকানের দর দিন।' : 'No verified local prices are available. Open the source report or enter your shop price in the shopping list.')}</p>}

        <p className="market-results">{bn ? `${number(matching.length)}টি পণ্যের মধ্যে ${number(visible.length)}টি দেখানো হচ্ছে` : `Showing ${number(visible.length)} of ${number(matching.length)} products`}</p>
        {!matching.length && !notListed.length && <div className="market-empty"><p>{bn ? 'মিলে এমন কোনো পণ্য নেই।' : 'No matching products.'}</p>
          <button className="market-quiet" type="button" onClick={() => { chooseCategory(null); setQuery(''); setFavoritesOnly(false); setPricedOnly(false) }}>{bn ? 'ফিল্টার মুছুন' : 'Clear filters'}</button></div>}
        <ul className="market-grid market-product-grid">
          {visible.map(product => {
            const id = product.id, name = product[lang], row = prices.get(id)
            const inBasket = !!preferences.basket[id]
            return <MarketProductCard key={id} product={product} category={categoryNames.get(product.categoryId)?.[lang]} report={report} row={row} feed={feed} priorFeed={priorFeed} lang={lang}
              addLabel={inBasket ? (bn ? 'তালিকা দেখুন' : 'Open shopping list') : (bn ? 'তালিকায় যোগ করুন' : 'Add to shopping list')} ready={ready} inBasket={inBasket}
              favorite={<WatchButton label={name} lang={lang} active={preferences.favorites.includes(id)} disabled={!ready} onClick={() => watch(id)} />}
              onInclude={() => {
                if (inBasket) { openPanel('basket'); return }
                changeEntry(id, { quantity: '1', unit: row?.unit ?? product.units[0], shopPrice: '' })
                setSelectionNotice(bn ? `${name} তালিকায় যোগ হয়েছে।` : `${name} added to the shopping list.`)
              }} />
          })}
        </ul>
        {!!notListed.length && <section className="market-notice" aria-label={bn ? 'প্রকাশকের তালিকায় না থাকা পছন্দের পণ্য' : 'Saved products not in this catalogue'}>
          <h3>{bn ? 'প্রকাশকের বর্তমান তালিকায় নেই' : 'Not in the publisher’s current catalogue'}</h3>
          <ul>{notListed.map(id => <li key={id} className="market-unlisted">
            <code>{id}</code><button type="button" className="market-quiet" aria-label={`${bn ? 'পছন্দ থেকে সরান' : 'Remove from watchlist'}: ${id}`} onClick={() => watch(id)}>{bn ? 'সরান' : 'Remove'}</button>
          </li>)}</ul>
        </section>}
        {matching.length > visible.length && <button type="button" className="market-button market-more" onClick={() => setLimit(current => current + PAGE_SIZE)}>{bn ? 'আরও পণ্য দেখুন' : 'Show more products'}</button>}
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

      {panel === 'basket' && <MarketBasket lang={lang} basket={preferences.basket} catalog={products} report={report} marketName={market && marketLabel(market)} previous={oldReport} onChange={changeEntry} onBrowse={() => openPanel('essentials')} />}
      <div hidden={panel !== 'quotes'}><JewelleryTools lang={lang} /></div>
    </div></div>
  )
}
