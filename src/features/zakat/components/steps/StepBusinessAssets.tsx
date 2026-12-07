'use client'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT } from '../../types'
export default function StepBusinessAssets() {
  const { inputs, results, setBusinessField } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'ব্যবসার সম্পদ' : 'Business Assets'}</h2>
        <p className="tool-muted">{bn ? 'মজুত পণ্য ও ব্যবসার নগদ লিখুন। একই সম্পদ একবারই গণনা করুন।' : 'Add inventory, stock, and business cash. Do not count the same asset in more than one field.'}</p>
      </div>
      <div className="zk-fields">
        <CurrencyInput label={bn ? 'মজুতের মূল্য' : 'Inventory Value'} value={inputs.inventoryValue} onChange={(v) => setBusinessField('inventoryValue', v)} step={1000} />
        <CurrencyInput label={bn ? 'বিক্রয়যোগ্য পণ্য' : 'Saleable Stock'} value={inputs.saleableStock} onChange={(v) => setBusinessField('saleableStock', v)} step={1000} />
        <CurrencyInput label={bn ? 'ব্যবসার নগদ' : 'Business Cash'} value={inputs.businessCash} onChange={(v) => setBusinessField('businessCash', v)} step={1000} />
      </div>
      <div className="zk-subtotal"><span>{bn ? 'উপমোট' : 'Subtotal'}</span><span className="zk-subtotal-value">{formatBDT(results.totalBusinessAssets)}</span></div>
    </div>
  )
}
