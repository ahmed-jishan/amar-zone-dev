'use client'

import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT, toGrams, unitSuffix, type WeightUnit } from '../../types'

const PURITIES = [18, 21, 22, 24]
const UNITS: WeightUnit[] = ['gram', 'vori', 'tola']

export default function StepGold() {
  const { inputs, results, setGoldWeight, setGoldPurity, setGoldUnit } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')
  const suffix = unitSuffix(inputs.goldUnit)

  return (
    <div className="space-y-4">
      <div className="zk-step-heading">
        <h2 tabIndex={-1} className="tool-section-title">{bn ? 'স্বর্ণ' : 'Gold'}</h2>
        <p className="tool-muted">{bn ? 'স্বর্ণের ওজন ও ক্যারাট লিখুন।' : 'Record the weight and purity of your gold.'}</p>
      </div>

      {/* Unit Selector */}
      <div className="zk-input-group">
        <p className="zk-input-label">{bn ? 'একক' : 'Unit'}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={bn ? 'স্বর্ণের ওজনের একক' : 'Gold weight unit'}>
          {UNITS.map((u) => (
            <button
              key={u}
              type="button" aria-pressed={inputs.goldUnit === u}
              onClick={() => setGoldUnit(u)}
              className={`zk-unit-btn ${inputs.goldUnit === u ? 'zk-unit-active' : ''}`}
            >
              {u === 'gram' ? (bn ? 'গ্রাম' : 'Gram') : u === 'vori' ? (bn ? 'ভরি' : 'Vori') : (bn ? 'তোলা' : 'Tola')}
            </button>
          ))}
        </div>
      </div>

      {/* Purity Selector */}
      <div className="zk-input-group">
        <p className="zk-input-label">{bn ? 'বিশুদ্ধতা' : 'Purity'}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={bn ? 'স্বর্ণের বিশুদ্ধতা' : 'Gold purity'}>
          {PURITIES.map((p) => (
            <button
              key={p}
              type="button" aria-pressed={inputs.goldPurity === p}
              onClick={() => setGoldPurity(p)}
              className={`zk-purity-btn ${inputs.goldPurity === p ? 'zk-purity-active' : ''}`}
            >
              {p}K
            </button>
          ))}
        </div>
      </div>

      <CurrencyInput
        label={`${bn ? 'ওজন' : 'Weight'} (${suffix})`}
        value={inputs.goldWeight}
        onChange={setGoldWeight}
        step={0.1}
        suffix={suffix}
        prefix=""
      />

      <div className="zk-subtotal">
        <span>{bn ? 'স্বর্ণের মূল্য' : 'Gold Value'}</span>
        <span className="zk-subtotal-value">{inputs.goldWeight && !results.goldPricePerGram ? (bn ? 'দাম প্রয়োজন' : 'Rate needed') : formatBDT(results.goldValue)}</span>
      </div>

      {inputs.goldWeight > 0 && (
        <div className="zk-conversion-note">
          {toGrams(inputs.goldWeight, inputs.goldUnit).toLocaleString(bn ? 'bn-BD' : 'en-BD', { maximumFractionDigits: 4 })} {bn ? 'গ্রাম মোট' : 'g total'} · {inputs.goldPurity}K
        </div>
      )}
    </div>
  )
}
