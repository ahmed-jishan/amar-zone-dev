'use client'

import { PenLine, Wifi, WifiOff, RefreshCw } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT, priceSourceLabel } from '../../types'

export default function StepMarketPrices() {
  const { inputs, results, setMarketMode, setManualGoldPrice, setManualSilverPrice, isLiveLoading: isLoading, refreshMarket, quote } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const locale = bn ? 'bn-BD' : 'en-GB'
  const isLive = inputs.marketMode === 'live'

  return (
    <div className="space-y-5">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'ধাতুর দাম' : 'Market Prices'}</h2>
        <p className="tool-muted">{bn ? 'স্বর্ণ ও রূপার স্থানীয় দাম দিন অথবা বাজারদর দেখুন।' : 'Enter local gold and silver rates, or check market estimates.'}</p>
      </div>

      <div className="grid grid-cols-2 gap-3" role="group" aria-label={bn ? 'দামের উৎস' : 'Price source'}>
        <button
          type="button" aria-pressed={!isLive}
          onClick={() => setMarketMode('manual')}
          className={`zk-mode-card ${!isLive ? 'zk-mode-active' : ''}`}
        >
          <PenLine size={20} aria-hidden="true" />
          <span className="zk-mode-label">{bn ? 'স্থানীয় দাম' : 'My Own Prices'}</span>
          <span className="zk-mode-desc">{bn ? 'নিজে দাম দিন' : 'Enter local rates'}</span>
        </button>
        <button
          type="button" aria-pressed={isLive}
          onClick={() => setMarketMode('live')}
          className={`zk-mode-card ${isLive ? 'zk-mode-active' : ''}`}
        >
          {isLoading ? (
            <RefreshCw size={20} className="motion-safe:animate-spin text-[var(--zk-accent)]" aria-hidden="true" />
          ) : results.calculationSource === 'live' ? (
            <Wifi size={20} className="text-[var(--zk-green)]" />
          ) : (
            <WifiOff size={20} className="text-[var(--zk-muted)]" />
          )}
          <span className="zk-mode-label">{bn ? 'বাজারদর' : 'Market prices'}</span>
          <span className="zk-mode-desc">{bn ? 'নতুন বা সংরক্ষিত দাম' : 'Check online or use cache'}</span>
        </button>
      </div>

      {isLive && (
        <div className="zk-card space-y-3" aria-busy={isLoading}>
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <span className="text-sm font-semibold text-[var(--zk-text)]">{priceSourceLabel(results.calculationSource, bn)}</span>
            <button type="button" onClick={() => void refreshMarket(true)} disabled={isLoading} className="tool-button">
              <RefreshCw size={15} className={isLoading ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
              {isLoading ? (bn ? 'দেখা হচ্ছে…' : 'Checking...') : (bn ? 'দাম আপডেট করুন' : 'Refresh')}
            </button>
          </div>
          {!isLoading && !quote && <p className="tool-muted" role="status">{bn ? 'দাম পাওয়া যায়নি। স্থানীয় দাম দিন বা অনলাইনে আবার চেষ্টা করুন।' : 'No rates are available on this device. Enter local prices or try again online.'}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="zk-price-box">
              <span className="zk-price-label">{bn ? 'স্বর্ণ' : 'Gold'}</span>
              <span className="zk-price-value">{quote ? formatBDT(quote.goldPrice) : 'Unavailable'}</span>
              <span className="zk-price-unit">/ gram</span>
            </div>
            <div className="zk-price-box">
              <span className="zk-price-label">{bn ? 'রূপা' : 'Silver'}</span>
              <span className="zk-price-value">{quote ? formatBDT(quote.silverPrice) : 'Unavailable'}</span>
              <span className="zk-price-unit">/ gram</span>
            </div>
          </div>
          <p className="tool-muted">
            {quote && <>{bn ? 'সংগ্রহের সময়:' : 'Retrieved'} {new Date(quote.timestamp).toLocaleString(locale)}. </>}
            {quote?.metalsAsOf && <>{bn ? 'ধাতুর পুরোনো দরের সময়:' : 'Oldest metal quote:'} {new Date(quote.metalsAsOf).toLocaleString(locale)}. </>}
            {quote?.exchangeAsOf && <>{bn ? 'বিনিময় হারের তারিখ:' : 'Exchange rate from'} {new Date(quote.exchangeAsOf).toLocaleDateString(locale)}. </>}
            {quote?.provider === 'gold-api' && <>Gold API spot prices, converted to BDT with ExchangeRate-API. </>}
            {bn ? 'বাজারদরের সঙ্গে স্থানীয় দামের পার্থক্য থাকতে পারে।' : 'Market estimates may differ from local prices.'}
          </p>
        </div>
      )}
      <div className="zk-manual-rates zk-fields" hidden={isLive}>
        <CurrencyInput label={bn ? 'খাঁটি স্বর্ণের দাম (প্রতি গ্রাম, ২৪ ক্যারাট)' : 'Pure gold price (BDT per gram, 24K)'} value={inputs.manualGoldPrice} onChange={setManualGoldPrice} step={100} />
        <CurrencyInput label={bn ? 'রূপার দাম (প্রতি গ্রাম)' : 'Silver Price (per gram)'} value={inputs.manualSilverPrice} onChange={setManualSilverPrice} step={10} />
      </div>
    </div>
  )
}
