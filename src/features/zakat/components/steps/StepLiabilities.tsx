'use client'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT } from '../../types'
export default function StepLiabilities() {
  const { inputs, results, setLiabilityField } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'দায়' : 'Liabilities'}</h2>
        <p className="tool-muted">{bn ? 'এক চন্দ্রবছরের মধ্যে পরিশোধযোগ্য স্বল্পমেয়াদি দেনা ও বকেয়া লিখুন।' : 'Include only immediate or short-term debts due within one lunar year.'}</p>
      </div>
      <div className="zk-fields">
        <CurrencyInput label={bn ? 'স্বল্পমেয়াদি ঋণ' : 'Short-Term Debt'} value={inputs.shortTermDebt} onChange={(v) => setLiabilityField('shortTermDebt', v)} step={1000} />
        <CurrencyInput label={bn ? 'বকেয়া পরিশোধ' : 'Outstanding Payments'} value={inputs.outstandingPayments} onChange={(v) => setLiabilityField('outstandingPayments', v)} step={500} />
        <CurrencyInput label={bn ? 'অন্যান্য দায়' : 'Other Liabilities'} value={inputs.otherLiabilities} onChange={(v) => setLiabilityField('otherLiabilities', v)} step={500} />
      </div>
      <div className="zk-subtotal zk-subtotal-danger"><span>{bn ? 'মোট দায়' : 'Total Liabilities'}</span><span className="zk-subtotal-value">{formatBDT(results.totalLiabilities)}</span></div>
    </div>
  )
}
