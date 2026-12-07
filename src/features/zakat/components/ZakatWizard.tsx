'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUp, Check } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../store/zakatStore'
import { useMarketPrice } from '../hooks/useMarketPrice'
import NisabBadge from './ui/NisabBadge'
import '@/features/zakat/components/zakat.css'

import StepNisabMethod from './steps/StepNisabMethod'
import StepMarketPrices from './steps/StepMarketPrices'
import StepCashSavings from './steps/StepCashSavings'
import StepGold from './steps/StepGold'
import StepSilver from './steps/StepSilver'
import StepBusinessAssets from './steps/StepBusinessAssets'
import StepLiabilities from './steps/StepLiabilities'
import StepResults, { type ReviewedEstimate } from './steps/StepResults'

const STEPS = [
  { id: 'nisab', en: 'Nisab method', bn: 'নিসাবের পদ্ধতি', component: StepNisabMethod },
  { id: 'prices', en: 'Metal prices', bn: 'ধাতুর দাম', component: StepMarketPrices },
  { id: 'cash', en: 'Cash & savings', bn: 'নগদ ও সঞ্চয়', component: StepCashSavings },
  { id: 'gold', en: 'Gold', bn: 'স্বর্ণ', component: StepGold },
  { id: 'silver', en: 'Silver', bn: 'রূপা', component: StepSilver },
  { id: 'business', en: 'Business assets', bn: 'ব্যবসার সম্পদ', component: StepBusinessAssets },
  { id: 'debts', en: 'Liabilities', bn: 'দায়', component: StepLiabilities },
  { id: 'results', en: 'Estimate', bn: 'আনুমানিক হিসাব', component: null },
]

export default function ZakatWizard({ active = true }: { active?: boolean } = {}) {
  const { currentStep, goNext, goBack, storageError, results, inputs, quote } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const lang = bn ? 'bn' : 'en'
  const [furthestStep, setFurthestStep] = useState(currentStep)
  const [reviewed, setReviewed] = useState<ReviewedEstimate | null>(() => currentStep === STEPS.length - 1 ? { results, inputs, quote } : null)
  const wizard = useRef<HTMLDivElement>(null)
  const stepPane = useRef<HTMLDivElement>(null)
  const draftError = useRef<HTMLParagraphElement>(null)
  const previousStep = useRef(currentStep)
  useMarketPrice(active)

  const isFirst = currentStep === 0
  const isLast = currentStep === STEPS.length - 1
  const number = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-GB')

  useEffect(() => { setFurthestStep(previous => Math.max(previous, currentStep)) }, [currentStep])
  useLayoutEffect(() => {
    if (!active || currentStep === previousStep.current) return
    previousStep.current = currentStep
    stepPane.current?.querySelector('h2')?.focus({ preventScroll: true })
    wizard.current?.scrollIntoView({ block: 'start' })
  }, [active, currentStep])

  const advance = () => {
    const invalid = Array.from(stepPane.current?.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]') ?? [])
      .find(input => !input.closest('[hidden]'))
    if (invalid) { invalid.focus(); return }
    if (storageError) { draftError.current?.focus(); return }
    if (currentStep === STEPS.length - 2) setReviewed({ results, inputs, quote })
    goNext()
  }

  return (
    <div className="zk-root" ref={wizard}>
      <aside className="tool-glass zk-guide" aria-label={bn ? 'হিসাবের ধাপ' : 'Calculation steps'}>
        <div className="zk-guide-caption">
          <span className="tool-overline">{bn ? 'হিসাবের ধাপ' : 'Calculation steps'}</span>
          <span className="tool-badge">{number(currentStep + 1)} / {number(STEPS.length)}</span>
        </div>
        <p className="zk-current-label">{STEPS[currentStep][lang]}</p>
        <ol className="zk-progress-row" role="list">
          {STEPS.map((step, index) => <li key={step.id} aria-current={index === currentStep ? 'step' : undefined} data-done={index < currentStep || undefined}>
            <span className="zk-progress-dot" aria-hidden="true">{index < currentStep ? <Check size={12} /> : number(index + 1)}</span>
            <span className="zk-progress-label">{step[lang]}</span>
          </li>)}
        </ol>
      </aside>

      <div className="tool-glass zk-workpad">
        {storageError && <p role="alert" ref={draftError} tabIndex={-1} className="tool-alert">{storageError}</p>}
        {currentStep > 0 && !isLast && <NisabBadge />}
        <div className="zk-step-content">
          {STEPS.map(({ id, component: Step }, index) => index <= Math.max(furthestStep, currentStep) && (
            <div className="zk-step-pane" key={id} data-step={id} hidden={index !== currentStep} ref={index === currentStep ? stepPane : undefined}>
              {Step ? <Step /> : <StepResults reviewed={reviewed} />}
            </div>
          ))}
        </div>
        <div className="zk-nav-row">
          <button type="button" onClick={goBack} disabled={isFirst} className="tool-button"><ArrowLeft size={16} aria-hidden="true" />{bn ? 'পেছনে' : 'Back'}</button>
          {isLast ? <button type="button" className="tool-button" onClick={() => {
            wizard.current?.closest('.home-root')?.querySelector<HTMLElement>('.tool-hero h1')?.focus({ preventScroll: true })
            wizard.current?.closest('.shell-content')?.scrollTo({ top: 0 })
          }}>
            <ArrowUp size={16} aria-hidden="true" />{bn ? 'ওপরে' : 'Top'}
          </button> : <button type="button" onClick={advance} className="tool-button tool-primary">
            {currentStep === STEPS.length - 2 ? (bn ? 'হিসাব দেখুন' : 'View estimate') : (bn ? 'পরবর্তী' : 'Next')}
            <ArrowRight size={16} aria-hidden="true" />
          </button>}
        </div>
      </div>
    </div>
  )
}
