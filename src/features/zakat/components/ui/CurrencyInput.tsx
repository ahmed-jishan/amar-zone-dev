'use client'

// ── Premium BDT Currency Input with Stepper ──

import { useId, useState } from 'react'
import { parseZakatNumber } from '../../types'

interface CurrencyInputProps {
  label: string
  value: number
  onChange: (value: number) => boolean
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
  const [draft, setDraft] = useState<
    { raw: string; number: number; suffix?: string } | { raw: string; error: 'invalid' | 'unsaved' } | null
  >(null)
  const error = draft && 'error' in draft ? draft.error : null
  const displayValue = draft && ('error' in draft || (draft.number === value && draft.suffix === suffix))
    ? draft.raw : value === 0 ? '' : String(+value.toPrecision(15))
  const handleChange = (raw: string) => {
    const number = raw === '' ? 0 : parseZakatNumber(raw, suffix, prefix)
    if (number === null || number < min || number > max) {
      setDraft({ raw, error: 'invalid' })
    } else {
      setDraft(onChange(number) ? { raw, number, suffix } : { raw, error: 'unsaved' })
    }
  }
  const adjust = (by: number) => {
    const number = Math.max(min, Math.min(max, +(value + by).toPrecision(15)))
    setDraft(onChange(number) ? null : { raw: String(number), error: 'unsaved' })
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
            onChange={e => handleChange(e.target.value)}
            onBlur={() => setDraft(current => current && 'error' in current ? current : null)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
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
      {error && (
        <p id={`${id}-error`} role="alert" className="zk-field-error">
          {error === 'unsaved' ? 'Amount not saved. Edit it again to retry.'
            : <>Input not applied. Enter a number from {min} to {max}, using a dot for decimals.</>}
        </p>
      )}
    </div>
  )
}
