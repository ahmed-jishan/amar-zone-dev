'use client'

import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT, toGrams, unitSuffix, type WeightUnit } from '../../types'

const UNITS: WeightUnit[] = ['gram', 'vori', 'tola']

export default function StepSilver() {
  const { inputs, results, setSilverWeight, setSilverUnit } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const suffix = unitSuffix(inputs.silverUnit)

  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'রূপা' : 'Silver'}</h2>
        <p className="tool-muted">{bn ? 'আপনার কাছে থাকা রূপার ওজন লিখুন।' : 'Enter the weight of silver you hold.'}</p>
      </div>

      <div className="zk-input-group">
        <p className="zk-input-label">{bn ? 'একক' : 'Unit'}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={bn ? 'রূপার ওজনের একক' : 'Silver weight unit'}>
          {UNITS.map((u) => (
            <button
              key={u}
              type="button" aria-pressed={inputs.silverUnit === u}
              onClick={() => setSilverUnit(u)}
              className={`zk-unit-btn ${inputs.silverUnit === u ? 'zk-unit-active' : ''}`}
            >
              {u === 'gram' ? (bn ? 'গ্রাম' : 'Gram') : u === 'vori' ? (bn ? 'ভরি' : 'Vori') : (bn ? 'তোলা' : 'Tola')}
            </button>
          ))}
        </div>
      </div>

      <CurrencyInput
        label={`${bn ? 'ওজন' : 'Weight'} (${suffix})`}
        value={inputs.silverWeight}
        onChange={setSilverWeight}
        step={0.1}
        suffix={suffix}
        prefix=""
      />

      <div className="zk-subtotal">
        <span>{bn ? 'রূপার মূল্য' : 'Silver Value'}</span>
        <span className="zk-subtotal-value">{inputs.silverWeight && !results.silverPricePerGram ? (bn ? 'দাম প্রয়োজন' : 'Rate needed') : formatBDT(results.silverValue)}</span>
      </div>

      {inputs.silverWeight > 0 && inputs.silverUnit !== 'gram' && (
        <div className="zk-conversion-note">
          {toGrams(inputs.silverWeight, inputs.silverUnit).toLocaleString(bn ? 'bn-BD' : 'en-BD', { maximumFractionDigits: 4 })} {bn ? 'গ্রাম মোট' : 'g total'}
        </div>
      )}
    </div>
  )
}
