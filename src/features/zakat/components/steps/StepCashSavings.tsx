'use client'

import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT } from '../../types'

export default function StepCashSavings() {
  const { inputs, results, setCashField } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')

  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'নগদ ও সঞ্চয়' : 'Cash & Savings'}</h2>
        <p className="tool-muted">{bn ? 'হাতে থাকা টাকা ও সঞ্চয় লিখুন।' : 'Add the money you hold in cash and savings.'}</p>
      </div>
      <div className="zk-fields">
        <CurrencyInput label={bn ? 'হাতে নগদ' : 'Cash in Hand'} value={inputs.cashInHand} onChange={(v) => setCashField('cashInHand', v)} step={500} />
        <CurrencyInput label={bn ? 'ব্যাংক ব্যালেন্স' : 'Bank Balance'} value={inputs.bankBalance} onChange={(v) => setCashField('bankBalance', v)} step={1000} />
        <CurrencyInput label={bn ? 'মোবাইল ব্যাংকিং' : 'Mobile Banking'} value={inputs.mobileBanking} onChange={(v) => setCashField('mobileBanking', v)} step={500} />
        <CurrencyInput label={bn ? 'অন্যান্য সঞ্চয়' : 'Other Savings'} value={inputs.otherSavings} onChange={(v) => setCashField('otherSavings', v)} step={500} />
      </div>
      {results && (
        <div className="zk-subtotal">
          <span>{bn ? 'উপমোট' : 'Subtotal'}</span>
          <span className="zk-subtotal-value">{formatBDT(results.totalCashSavings)}</span>
        </div>
      )}
    </div>
  )
}
