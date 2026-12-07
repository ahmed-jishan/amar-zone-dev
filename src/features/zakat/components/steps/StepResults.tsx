'use client'

import { ArrowRight, Banknote, Coins, Building2, CircleDollarSign, Scale, Receipt, HandCoins } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore, type ZakatStoreState } from '../../store/zakatStore'
import ResultCard from '../ui/ResultCard'
import DisclaimerCard from '../ui/DisclaimerCard'
import IslamicEducationCard from '../ui/IslamicEducationCard'
import { formatBDT } from '../../types'

export type ReviewedEstimate = Pick<ZakatStoreState, 'results' | 'inputs' | 'quote'>

export default function StepResults({ reviewed }: { reviewed: ReviewedEstimate | null }) {
  const current = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const { results, inputs } = reviewed ?? current
  const changed = reviewed && (inputs !== current.inputs || results.goldPricePerGram !== current.results.goldPricePerGram ||
    results.silverPricePerGram !== current.results.silverPricePerGram || results.calculationSource !== current.results.calculationSource)
  const reviewPrices = <button type="button" className="tool-button" onClick={() => current.setCurrentStep(1)}>
    {bn ? 'দাম যাচাই করুন' : 'Review prices'}<ArrowRight size={16} aria-hidden="true" />
  </button>
  if (current.storageError || !results.canEstimate) return <div className="zk-card space-y-3">
    <h2 tabIndex={-1} className="tool-section-title">{bn ? 'এখনও হিসাব করা যাচ্ছে না' : 'Cannot estimate Zakat yet'}</h2>
    <p className="tool-muted">{current.storageError
      ? (bn ? 'খসড়াটি পড়া বা সংরক্ষণ করা যায়নি। আবার হিসাব করার আগে সংরক্ষণের সমস্যাটি ঠিক করুন।' : 'Resolve the draft storage error before relying on an estimate.')
      : (bn ? 'নিসাবের জন্য বেছে নেওয়া ধাতু ও আপনার কাছে থাকা প্রতিটি ধাতুর দাম দিন।' : 'Enter a positive price for the selected nisab metal and for each metal you hold.')}</p>
    {reviewPrices}
    <DisclaimerCard estimate={reviewed} bn={bn} />
  </div>

  const method = inputs.nisabMethod === 'gold' ? (bn ? 'স্বর্ণ' : 'Gold') : (bn ? 'রূপা' : 'Silver')

  return (
    <div className="space-y-4">
      <section className="zk-estimate" aria-labelledby="zk-estimate-title">
        <p className="tool-overline"><HandCoins size={17} aria-hidden="true" />{bn ? 'আপনার আনুমানিক হিসাব' : 'Your estimate'}</p>
        <h2 id="zk-estimate-title" tabIndex={-1} className="tool-section-title">{bn ? 'আনুমানিক যাকাত (২.৫%)' : 'Estimated Zakat (2.5%)'}</h2>
        <p className="zk-estimate-amount">{formatBDT(results.zakatDue)}</p>
        <div className="zk-estimate-meta">
          <span className="tool-badge">{results.isEligible ? (bn ? 'নিসাবে পৌঁছেছে' : 'Nisab reached') : (bn ? 'নিসাবের নিচে' : 'Below nisab')}</span>
          {reviewPrices}
        </div>
      </section>
      {changed && <p className="tool-alert" role="status">{bn ? 'এই হিসাবের পর দাম বা খসড়া বদলেছে। আবার হিসাব করার আগে দাম যাচাই করুন।' : 'Rates or the draft have changed since this estimate. Review prices before calculating again.'}</p>}

      <section aria-labelledby="zk-breakdown">
        <h3 id="zk-breakdown" className="tool-section-title mb-2">{bn ? 'হিসাবের বিবরণ' : 'Estimate breakdown'}</h3>
        <div className="zk-results-grid">
          <ResultCard icon={<Scale size={18} />} label={`${method} ${bn ? 'নিসাব' : 'Nisab Threshold'}`} value={formatBDT(results.selectedNisabThreshold)} accent="var(--zk-accent)" />
          <ResultCard icon={<Scale size={18} />} label={bn ? 'নিট সম্পদ' : 'Net Wealth'} value={formatBDT(results.netWealth)} accent="var(--zk-accent)" large />
          <ResultCard icon={<Banknote size={18} />} label={bn ? 'নগদ ও সঞ্চয়' : 'Cash & Savings'} value={formatBDT(results.totalCashSavings)} accent="var(--zk-green)" />
          <ResultCard icon={<Building2 size={18} />} label={bn ? 'ব্যবসার সম্পদ' : 'Business Assets'} value={formatBDT(results.totalBusinessAssets)} accent="var(--zk-blue)" />
          <ResultCard icon={<Coins size={18} />} label={bn ? 'স্বর্ণের মূল্য' : 'Gold Value'} value={formatBDT(results.goldValue)} accent="var(--zk-amber)" />
          <ResultCard icon={<CircleDollarSign size={18} />} label={bn ? 'রূপার মূল্য' : 'Silver Value'} value={formatBDT(results.silverValue)} accent="var(--zk-muted)" />
          <ResultCard icon={<Scale size={18} />} label={bn ? 'মোট সম্পদ' : 'Total Assets'} value={formatBDT(results.totalAssets)} accent="var(--zk-accent)" />
          <ResultCard icon={<Receipt size={18} />} label={bn ? 'মোট দায়' : 'Total Liabilities'} value={formatBDT(results.totalLiabilities)} accent="var(--zk-red)" />
        </div>
      </section>
      <DisclaimerCard estimate={reviewed} bn={bn} />
      <IslamicEducationCard />
    </div>
  )
}
