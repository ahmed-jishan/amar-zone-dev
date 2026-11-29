'use client'

import { useZakatStore } from '../../store/zakatStore'
import CurrencyInput from '../ui/CurrencyInput'
import { formatBDT, toGrams, unitName, unitSuffix, type WeightUnit } from '../../types'

const UNITS: WeightUnit[] = ['gram', 'vori', 'tola']

export default function StepSilver() {
  const { inputs, results, setSilverWeight, setSilverUnit } = useZakatStore()
  const suffix = unitSuffix(inputs.silverUnit)

  return (
    <div className="space-y-4">
      <div className="text-center mb-4">
        <h2 className="text-lg font-bold text-[var(--zk-text)]">Silver</h2>
        <p className="text-sm text-[var(--zk-muted)] mt-1">Enter your silver holdings</p>
      </div>

      <div className="zk-input-group">
        <label className="zk-input-label">Unit</label>
        <div className="flex gap-2">
          {UNITS.map((u) => (
            <button
              key={u}
              onClick={() => setSilverUnit(u)}
              className={`zk-unit-btn ${inputs.silverUnit === u ? 'zk-unit-active' : ''}`}
            >
              {unitName(u)}
            </button>
          ))}
        </div>
      </div>

      <CurrencyInput
        label={'Weight (' + suffix + ')'}
        value={inputs.silverWeight}
        onChange={setSilverWeight}
        step={0.1}
        suffix={suffix}
        prefix=""
      />

      <div className="zk-subtotal">
        <span>Silver Value</span>
        <span className="zk-subtotal-value">{inputs.silverWeight && !results.silverPricePerGram ? 'Rate needed' : formatBDT(results.silverValue)}</span>
      </div>

      {inputs.silverWeight > 0 && inputs.silverUnit !== 'gram' && (
        <div className="zk-conversion-note">
          {toGrams(inputs.silverWeight, inputs.silverUnit).toLocaleString('en-BD', { maximumFractionDigits: 4 })} g total
        </div>
      )}
    </div>
  )
}
