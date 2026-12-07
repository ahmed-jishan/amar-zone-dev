'use client'

import { Gem, Sparkles } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import { formatBDT, GOLD_NISAB_GRAMS, SILVER_NISAB_GRAMS, priceSourceLabel } from '../../types'

export default function StepNisabMethod() {
  const { inputs, results, setNisabMethod } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const needsRate = bn ? 'দাম প্রয়োজন' : 'Rate needed'

  const options = [
    {
      value: 'gold' as const,
      label: bn ? 'স্বর্ণের নিসাব' : 'Gold Nisab',
      desc: `${GOLD_NISAB_GRAMS} g (${bn ? '৭.৫ ভরি' : '7.5 vori'})`,
      valueDisplay: results.goldNisabThreshold ? formatBDT(results.goldNisabThreshold) : needsRate,
      icon: Gem,
    },
    {
      value: 'silver' as const,
      label: bn ? 'রূপার নিসাব' : 'Silver Nisab',
      desc: `${SILVER_NISAB_GRAMS} g (${bn ? '৫২.৫ ভরি' : '52.5 vori'})`,
      valueDisplay: results.silverNisabThreshold ? formatBDT(results.silverNisabThreshold) : needsRate,
      icon: Sparkles,
    },
  ]

  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'নিসাবের পদ্ধতি বেছে নিন' : 'Choose Nisab Method'}</h2>
        <p className="tool-muted">{bn ? 'সম্পদের ন্যূনতম সীমা নির্ধারণের জন্য একটি ধাতু বেছে নিন।' : 'Choose the metal used to determine the minimum wealth threshold.'}</p>
      </div>

      <div className="grid gap-3" role="group" aria-label={bn ? 'নিসাবের ধাতু' : 'Nisab metal'}>
        {options.map((opt) => {
          const isActive = inputs.nisabMethod === opt.value
          const Icon = opt.icon
          return (
            <button
              type="button"
              key={opt.value}
              onClick={() => setNisabMethod(opt.value)}
              className={`zk-option-card ${isActive ? 'zk-option-active' : ''}`}
              aria-pressed={isActive}
            >
              <span className={`zk-option-icon ${isActive ? 'zk-option-icon-active' : ''}`}><Icon size={20} aria-hidden="true" /></span>
              <span className="zk-option-copy">
                <span className="zk-option-label">{opt.label}</span>
                <span className="zk-option-desc">{opt.desc}</span>
              </span>
              <span className="zk-option-threshold">
                <span className="zk-option-value">{opt.valueDisplay}</span>
                <span className="zk-option-unit">{bn ? 'সীমা' : 'Threshold'}</span>
              </span>
              <span className={`zk-radio ${isActive ? 'zk-radio-active' : ''}`} aria-hidden="true">{isActive && <span className="zk-radio-dot" />}</span>
            </button>
          )
        })}
      </div>

      <p className="zk-nisab-summary">{bn ? 'দামের উৎস' : 'Rate source'}: <strong>{priceSourceLabel(results.calculationSource, bn)}</strong></p>
    </div>
  )
}
