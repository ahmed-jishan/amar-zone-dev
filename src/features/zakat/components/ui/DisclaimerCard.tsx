'use client'

// ── Islamic Guidance & Disclaimer Card ──

import { useZakatStore, type ZakatStoreState } from '../../store/zakatStore'
import { Info } from 'lucide-react'
import { priceSourceLabel } from '../../types'

export default function DisclaimerCard({ estimate, bn = false }: { estimate?: Pick<ZakatStoreState, 'results' | 'quote'> | null; bn?: boolean } = {}) {
  const current = useZakatStore()
  const locale = bn ? 'bn-BD' : 'en-GB'
  const { results, quote } = estimate ?? current
  const market = results.calculationSource !== 'manual' && quote

  return (
    <div className="zk-card zk-card-warning">
      <div className="flex items-start gap-3">
        <Info size={18} className="text-[var(--zk-amber)] mt-0.5 flex-shrink-0" />
        <div className="space-y-2">
          <p className="tool-muted">
            <strong>{bn ? 'হিসাবের সময় দামের উৎস' : `Calculation source${estimate ? ' at estimate time' : ''}`}:</strong> {priceSourceLabel(results.calculationSource, bn)}.
            {market && <> {bn ? 'দাম সংগ্রহের সময়:' : 'Retrieved'} {new Date(market.timestamp).toLocaleString(locale)}.
              {market.provider === 'gold-api' && <> Gold API spot prices converted with ExchangeRate-API.</>}
              {market.metalsAsOf && <> {bn ? 'ধাতুর পুরোনো দরের সময়:' : 'Oldest metal quote:'} {new Date(market.metalsAsOf).toLocaleString(locale)}.</>}
              {market.exchangeAsOf && <> {bn ? 'বিনিময় হারের তারিখ:' : 'Exchange rate as of'} {new Date(market.exchangeAsOf).toLocaleDateString(locale)}.</>}
            </>}
          </p>
          <p className="tool-muted">
            {bn ? 'আপনার দেওয়া তথ্যের ভিত্তিতে এটি একটি আনুমানিক হিসাব। জটিল আর্থিক পরিস্থিতিতে যোগ্য আলেমের পরামর্শ নিন।' : 'This calculator provides an estimated zakat amount based on the values you entered. For complex financial situations, consult a qualified Islamic scholar.'}
          </p>
          <p className="tool-muted">
            {bn ? 'স্থানীয় বর্তমান দাম ব্যবহার করুন। এই হিসাব ধরে নেয় যে প্রযোজ্য চন্দ্রবছর (হাওল) ও অন্যান্য শর্ত পূরণ হয়েছে।' : 'For the most accurate calculation, use the current market prices available in your local area. This estimate assumes the applicable lunar year (hawl) and other conditions have been met.'}
          </p>
        </div>
      </div>
    </div>
  )
}
