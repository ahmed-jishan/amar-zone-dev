'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { formatDay, formatDhakaTime, formatMoney, formatRange, isMetal, METALS, UNITS } from './catalog'
import { latestRetail, marketCatalog, type MarketFeed } from './feed'
import { EMPTY_PREFERENCES, readCachedMarketFeed, readMarketPreferences, type MarketPreferences } from './storage'

export default function TodayMarketCard({ bn }: { bn: boolean }) {
  const [{ preferences, feed }, setStored] = useState<{ preferences: MarketPreferences; feed: MarketFeed | null }>({ preferences: EMPTY_PREFERENCES, feed: null })
  useEffect(() => {
    const saved = readMarketPreferences()
    setStored({ preferences: saved, feed: saved.favorites.length ? readCachedMarketFeed() : null })
  }, [])
  const lang = bn ? 'bn' : 'en'
  const report = latestRetail(feed, preferences.marketId)
  const market = report && feed?.markets.find(item => item.id === report.marketId)
  const products = new Map(marketCatalog(feed).products.map(product => [product.id, product]))
  return <section className="today-card" aria-labelledby="today-market">
    <div className="today-card-head"><h2 id="today-market">{bn ? 'আজকের বাজার' : 'Market prices'}</h2>
      <Link className="today-link" href="/market/" prefetch={false}>{bn ? 'বাজার খুলুন' : 'Open market'}</Link></div>
    {!preferences.favorites.length ? <p className="today-empty">{bn ? 'নিত্যপণ্যের দর দেখুন ও পছন্দের পণ্য সেভ করুন।' : 'Check local prices and save the items you buy regularly.'}</p> : <>
      <p className="today-empty">{bn ? 'শেষ সেভ করা দর। নতুন দর দেখতে বাজার খুলুন।' : 'Last saved prices. Open Market to refresh.'}</p>
      <ul className="mt-2 space-y-2 text-sm">
        {preferences.favorites.slice(0, 4).map(id => {
          if (isMetal(id)) {
            const notice = feed?.metals
            const quote = notice?.prices.find(row => row.id === id)
            return <li key={id}><strong>{METALS[id][lang]}</strong> · {notice && quote ? <>
              {formatMoney(quote.paisaPerGram, lang)} {bn ? '/ গ্রাম' : '/ gram'}
              <span className="block text-[rgb(var(--muted))]">BAJUS · {notice.effectiveOn ? formatDay(notice.effectiveOn, lang) : (bn ? 'কার্যকর তারিখ উল্লেখ নেই' : 'effective date not stated')}
                {' · '}{bn ? 'উৎস দেখা হয়েছে:' : 'Source checked:'} {formatDhakaTime(notice.verifiedAt, lang)}</span>
            </> : (bn ? 'দর নেই' : 'No price available')}</li>
          }
          const product = products.get(id)
          const quote = product && report?.prices.find(row => row.id === id)
          return <li key={id}><strong>{product?.[lang] ?? `${bn ? 'সেভ করা পণ্য' : 'Saved product'} (${id})`}</strong> · {report && quote && market ? <>
            {formatRange(quote.lowPaisa, quote.highPaisa, lang)} / {UNITS[quote.unit][lang]}
            <span className="block text-[rgb(var(--muted))]">{bn ? `${market.nameBn}, ${market.districtBn}` : `${market.nameEn}, ${market.districtEn}`} · <time dateTime={report.observedAt ?? report.observedOn}>{report.observedAt ? formatDhakaTime(report.observedAt, lang) : formatDay(report.observedOn, lang)}</time></span>
          </> : (bn ? 'দর নেই' : 'No price available')}</li>
        })}
      </ul>
    </>}
  </section>
}
