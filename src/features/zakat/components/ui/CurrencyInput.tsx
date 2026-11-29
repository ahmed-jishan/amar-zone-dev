'use client'

// ── Premium BDT Currency Input with Stepper ──

import { useId, useState } from 'react'
import { parseZakatNumber } from '../../types'

interface CurrencyInputProps {
  label: string
  value: number
  onChange: (value: number) => void
  placeholder?: string
  min?: number
  max?: number
  step?: number
  suffix?: string
  prefix?: string
}

export default function CurrencyInput({
  label,
  value,
  onChange,
  placeholder = '0',
  min = 0,
  max = 999999999,
  step = 100,
  suffix,
  prefix = '৳',
}: CurrencyInputProps) {
  const id = useId()
  const [draft, setDraft] = useState<{ raw: string; number: number } | null>(null)
  const [error, setError] = useState(false)
  const displayValue = draft?.number === value ? draft.raw : value === 0 ? '' : String(+value.toPrecision(15))
  const handleChange = (raw: string) => {
    const number = raw === '' || raw === '.' ? 0 : parseZakatNumber(raw, suffix, prefix)
    if (number === null || number < min || number > max) { setError(true); return }
    setError(false)
    setDraft({ raw, number })
    onChange(number)
  }
  const adjust = (by: number) => {
    setError(false)
    setDraft(null)
    onChange(Math.max(min, Math.min(max, +(value + by).toPrecision(15))))
  }

  return (
    <div className="zk-input-group">
      <label className="zk-input-label" htmlFor={id}>{label}</label>
      <div className="zk-input-wrapper">
        <button
          type="button"
          onClick={() => adjust(-step)}
          className="zk-stepper-btn"
          aria-label={`Decrease ${label}`}
        >
          −
        </button>
        <div className="zk-input-field-wrap">
          {prefix && <span className="zk-input-prefix">{prefix}</span>}
          <input
            type="text"
            id={id} inputMode="decimal"
            value={displayValue}
            onChange={e => handleChange(e.target.value)} onBlur={() => setDraft(null)}
            placeholder={placeholder}
            className="zk-input-field"
          />
          {suffix && <span className="zk-input-suffix">{suffix}</span>}
        </div>
        <button
          type="button"
          onClick={() => adjust(step)}
          className="zk-stepper-btn"
          aria-label={`Increase ${label}`}
        >
          +
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-[var(--zk-red)]">Input not applied. Enter a number from {min} to {max}, using a dot for decimals.</p>}
    </div>
  )
}
