'use client'

// ── Islamic Guidance & Disclaimer Card ──

import { useZakatStore } from '../../store/zakatStore'
import { Info } from 'lucide-react'
import { priceSourceLabel } from '../../types'

export default function DisclaimerCard() {
  const { results, quote } = useZakatStore()
  const market = results.calculationSource !== 'manual' && quote

  return (
    <div className="zk-card zk-card-warning">
      <div className="flex items-start gap-3">
        <Info size={18} className="text-[var(--zk-amber)] mt-0.5 flex-shrink-0" />
        <div className="space-y-2">
          <p className="text-xs text-[var(--zk-muted)] leading-relaxed">
            <strong>Calculation source:</strong> {priceSourceLabel(results.calculationSource)}.
            {market && <> Retrieved {new Date(market.timestamp).toLocaleString()}.
              {market.provider === 'gold-api' && <> Gold API spot prices converted with ExchangeRate-API.</>}
              {market.metalsAsOf && <> Oldest metal quote: {new Date(market.metalsAsOf).toLocaleString()}.</>}
              {market.exchangeAsOf && <> Exchange rate as of {new Date(market.exchangeAsOf).toLocaleDateString()}.</>}
            </>}
          </p>
          <p className="text-xs text-[var(--zk-muted)] leading-relaxed">
            This calculator provides an estimated zakat amount based on the values you entered.
            For complex financial situations, consult a qualified Islamic scholar.
          </p>
          <p className="text-xs text-[var(--zk-muted)] leading-relaxed">
            For the most accurate calculation, use the current market prices available in your local area.
            This estimate assumes the applicable lunar year (hawl) and other conditions have been met.
          </p>
        </div>
      </div>
    </div>
  )
}
