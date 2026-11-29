'use client'

import { DollarSign, Wifi, WifiOff, RefreshCw } from 'lucide-react'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT, priceSourceLabel } from '../../types'

export default function StepMarketPrices() {
  const { inputs, results, setMarketMode, setManualGoldPrice, setManualSilverPrice, isLiveLoading: isLoading, refreshMarket, quote } = useZakatStore()
  const isLive = inputs.marketMode === 'live'

  return (
    <div className="space-y-5">
      <div className="text-center mb-4">
        <h2 className="text-lg font-bold text-[var(--zk-text)]">Market Prices</h2>
        <p className="text-sm text-[var(--zk-muted)] mt-1">Choose how to get gold & silver prices</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => setMarketMode('manual')}
          className={`zk-mode-card ${!isLive ? 'zk-mode-active' : ''}`}
        >
          <DollarSign size={20} className={`${!isLive ? 'text-[var(--zk-accent)]' : 'text-[var(--zk-muted)]'}`} />
          <span className="zk-mode-label">My Own Prices</span>
          <span className="zk-mode-desc">Enter local rates</span>
        </button>
        <button
          onClick={() => setMarketMode('live')}
          className={`zk-mode-card ${isLive ? 'zk-mode-active' : ''}`}
        >
          {isLoading ? (
            <RefreshCw size={20} className="animate-spin text-[var(--zk-accent)]" />
          ) : results.calculationSource === 'live' ? (
            <Wifi size={20} className="text-[var(--zk-green)]" />
          ) : (
            <WifiOff size={20} className="text-[var(--zk-muted)]" />
          )}
          <span className="zk-mode-label">Market prices</span>
          <span className="zk-mode-desc">Check online or use cache</span>
        </button>
      </div>

      {isLive ? (
        <div className="zk-card space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[var(--zk-text)]">{priceSourceLabel(results.calculationSource)}</span>
            <button onClick={() => void refreshMarket(true)} disabled={isLoading} className="text-xs text-[var(--zk-accent)] hover:underline flex items-center gap-1">
              <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
              {isLoading ? 'Checking...' : 'Refresh'}
            </button>
          </div>
          {!isLoading && !quote && <p role="status">No rates are available on this device. Enter local prices or try again online.</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="zk-price-box">
              <span className="zk-price-label">Gold</span>
              <span className="zk-price-value">{quote ? formatBDT(quote.goldPrice) : 'Unavailable'}</span>
              <span className="zk-price-unit">/ gram</span>
            </div>
            <div className="zk-price-box">
              <span className="zk-price-label">Silver</span>
              <span className="zk-price-value">{quote ? formatBDT(quote.silverPrice) : 'Unavailable'}</span>
              <span className="zk-price-unit">/ gram</span>
            </div>
          </div>
          <p className="text-xs text-[var(--zk-muted)] mt-2">
            {quote && <>Retrieved {new Date(quote.timestamp).toLocaleString()}. </>}
            {quote?.provider === 'gold-api' && <>Gold API spot prices, converted to BDT with ExchangeRate-API. </>}
            Market estimates may differ from local prices.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <CurrencyInput label="Pure gold price (BDT per gram, 24K)" value={inputs.manualGoldPrice} onChange={setManualGoldPrice} step={100} />
          <CurrencyInput label="Silver Price (per gram)" value={inputs.manualSilverPrice} onChange={setManualSilverPrice} step={10} />
        </div>
      )}
    </div>
  )
}
