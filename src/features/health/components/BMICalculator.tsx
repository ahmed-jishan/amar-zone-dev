'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Activity, ArrowDown, ArrowDownToLine, BookmarkPlus, Check, ChevronDown, HeartPulse, History, Minus, Plus, Ruler, Scale, ShieldCheck, Trash2 } from 'lucide-react'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { BMI_HISTORY_READ_ERROR, useHealthStore } from '../store/healthStore'
import {
  assessBMI, bmiDisplayValue, BMI_CATEGORIES, BMI_CUTOFFS, BMI_FIELDS, fromMetric, measurementText, metricMeasurement, rawBMI,
  type BMIField, type BMIRecord, type BMIUnit,
} from '../types'
import { BMI_COPY } from './bmiCopy'
import './bmi.css'

const FIELDS = ['weight', 'height'] as const
const UNITS = ['metric', 'imperial'] as const
const PAGE_SIZE = 5
const GAUGE_STOPS = [12, ...BMI_CUTOFFS, 38]
const GAUGE_GAP = 0.42

type Draft = Record<BMIField, { text: string; source: BMIUnit; unit: BMIUnit }>

function gaugePoint(value: number) {
  const angle = Math.PI * (value - GAUGE_STOPS[0]) / (GAUGE_STOPS[4] - GAUGE_STOPS[0])
  return [160 - 126 * Math.cos(angle), 153 - 126 * Math.sin(angle)]
}

const GAUGE_BANDS = BMI_CATEGORIES.map((category, i) => {
  const from = gaugePoint(GAUGE_STOPS[i] + GAUGE_GAP).join(' ')
  const to = gaugePoint(GAUGE_STOPS[i + 1] - GAUGE_GAP).join(' ')
  return { category, path: `M ${from} A 126 126 0 0 1 ${to}` }
})

function validDate(timestamp: number) {
  return Number.isFinite(new Date(timestamp).getTime())
}

export default function BMICalculator() {
  const bn = useSettingsStore(s => s.language === 'bn')
  const c = BMI_COPY[bn ? 'bn' : 'en']
  const locale = bn ? 'bn-BD' : 'en-US'
  const { calculateAndSave, history, clearHistory, storageError } = useHealthStore()
  const [draft, setDraft] = useState<Draft>({
    weight: { text: '', source: 'metric', unit: 'metric' },
    height: { text: '', source: 'metric', unit: 'metric' },
  })
  const [savedId, setSavedId] = useState<string | null>(null)
  const [notice, setNotice] = useState<'saved' | 'loaded' | 'cleared' | null>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [clearSnapshot, setClearSnapshot] = useState<BMIRecord[] | null>(null)
  const id = useId()
  const formId = `${id}-measurements`
  const historyId = `${id}-history`
  const reviewId = `${id}-review`
  const measurementHeading = useRef<HTMLHeadingElement>(null)
  const historyHeading = useRef<HTMLHeadingElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const recordList = useRef<HTMLOListElement>(null)
  const focusRecord = useRef<number | null>(null)

  const records = [...history].sort((a, b) => (validDate(b.date) ? b.date : -Infinity) - (validDate(a.date) ? a.date : -Infinity))
  const latest = records[0]
  const canUseLatest = latest && rawBMI(latest.weightKg, latest.heightCm) !== null
  const blocked = storageError === BMI_HISTORY_READ_ERROR
  const storageMessage = blocked ? c.readError : storageError ? c.writeError : null
  const reviewing = clearSnapshot === history && history.length > 0 && !blocked
  const saved = savedId !== null && history.some(record => record.id === savedId)
  const kg = metricMeasurement(draft.weight.text, 'weight', draft.weight.source)
  const cm = metricMeasurement(draft.height.text, 'height', draft.height.source)
  const raw = kg === null || cm === null ? null : rawBMI(kg, cm)
  const result = kg === null || cm === null ? null : assessBMI(kg, cm)

  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const scoreFormat = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 3 })
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const dateOnly = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const digitText = (text: string) => bn ? text.replace(/\d/g, d => String.fromCharCode(0x9e6 + Number(d))) : text
  const dateText = (date: number) => validDate(date) ? dateFormat.format(date) : c.missingDate
  const recordDate = (date: number) => validDate(date) ? <time dateTime={new Date(date).toISOString()}>{dateText(date)}</time> : c.missingDate
  const countText = (count: number) => c.recordCount(format.format(count), count === 1)
  const cutoff = BMI_CUTOFFS.map(value => format.format(value))
  const ranges = [c.below(cutoff[0]), c.bounded(cutoff[0], cutoff[1]), c.bounded(cutoff[1], cutoff[2]), c.atLeast(cutoff[2])]
  const activeBand = result ? BMI_CATEGORIES.indexOf(result.category) : -1
  const marker = raw === null || activeBand < 0 ? null : gaugePoint(
    Math.max(GAUGE_STOPS[activeBand] + GAUGE_GAP, Math.min(GAUGE_STOPS[activeBand + 1] - GAUGE_GAP, raw)),
  )
  const score = result ? bmiDisplayValue(result.bmi, raw) : null

  useEffect(() => {
    if (reviewing) cancelButton.current?.focus()
    else if (clearSnapshot) {
      setClearSnapshot(null)
      clearButton.current?.focus({ preventScroll: true })
    }
  }, [clearSnapshot, reviewing])

  useEffect(() => {
    if (focusRecord.current === null) return
    const row = recordList.current?.children[focusRecord.current]
    if (row instanceof HTMLElement) row.focus()
    focusRecord.current = null
  }, [visibleCount])

  function edit(field: BMIField, text: string) {
    setDraft(current => ({ ...current, [field]: { ...current[field], text, source: current[field].unit } }))
    setSavedId(null)
    setNotice(null)
  }

  function loadMeasurements(record: BMIRecord) {
    setDraft(current => ({
      weight: { ...current.weight, text: digitText(String(record.weightKg)), source: 'metric' },
      height: { ...current.height, text: digitText(String(record.heightCm)), source: 'metric' },
    }))
    setSavedId(null)
    setNotice('loaded')
    measurementHeading.current?.focus()
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (kg === null || cm === null || !result || saved || blocked) return
    const record = calculateAndSave(kg, cm)
    if (!record) return
    setSavedId(record.id)
    setNotice('saved')
  }

  function dismissClear() {
    setClearSnapshot(null)
    clearButton.current?.focus()
  }

  function confirmClear() {
    if (!reviewing || useHealthStore.getState().history !== clearSnapshot || !clearHistory()) return
    setClearSnapshot(null)
    setVisibleCount(PAGE_SIZE)
    setSavedId(null)
    setNotice('cleared')
    historyHeading.current?.focus()
  }

  return (
    <div className="bmi-workspace" lang={bn ? 'bn' : 'en'}>
      <div className="bmi-layout">
        <form id={formId} className="tool-glass bmi-measure" aria-labelledby={`${id}-measure-title`} onSubmit={save}>
          <header className="bmi-panel-head">
            <div>
              <p className="tool-overline">{c.measure}</p>
              <h2 id={`${id}-measure-title`} ref={measurementHeading} tabIndex={-1} className="tool-section-title">{c.measureTitle}</h2>
            </div>
            <span className="bmi-medallion" aria-hidden="true"><Ruler size={21} /></span>
          </header>
          <p className="tool-muted bmi-intro">{c.measureIntro}</p>

          <div className="bmi-fields">
            {FIELDS.map(field => {
              const entry = draft[field]
              const value = field === 'weight' ? kg : cm
              const spec = BMI_FIELDS[field]
              const fieldId = `${id}-${field}`
              const [unit, unitName] = c.units[field][entry.unit]
              const Icon = field === 'weight' ? Scale : Ruler
              const min = fromMetric(spec.min, field, entry.unit)
              const max = fromMetric(spec.max, field, entry.unit)
              const range = c.range(digitText(String(min)), digitText(String(max)), unit)
              const current = value === null ? null : fromMetric(value, field, entry.unit)
              const text = entry.source === entry.unit ? entry.text : value === null ? '' : digitText(measurementText(value, field, entry.unit))
              const invalid = text.trim() !== '' && value === null

              const step = (delta: number) => {
                if (current === null) return
                const next = Math.max(min, Math.min(max, current + delta))
                const short = String(Number(next.toFixed(3)))
                edit(field, digitText(next === min || next === max || metricMeasurement(short, field, entry.unit) === null ? String(next) : short))
              }

              return (
                <div className="bmi-field" key={field}>
                  <div className="bmi-field-head">
                    <label htmlFor={fieldId}>
                      <Icon size={16} aria-hidden="true" /> {c[field]}<span className="sr-only"> ({unitName})</span>
                    </label>
                    <div className="tool-segment bmi-unit-group" role="group" aria-label={c.unitGroup(c[field])}>
                      {UNITS.map(option => (
                        <button key={option} type="button" className="tool-button" aria-label={c.units[field][option][1]}
                          aria-pressed={entry.unit === option}
                          onClick={() => setDraft(current => ({ ...current, [field]: { ...current[field], unit: option } }))}>
                          {c.units[field][option][0]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="bmi-entry-controls">
                    <button type="button" className="tool-button bmi-step" aria-label={c.decrease(c[field])} aria-controls={fieldId}
                      disabled={current === null || current <= min} onClick={() => step(-1)}>
                      <Minus size={17} aria-hidden="true" />
                    </button>
                    <div className="bmi-entry" data-invalid={invalid || undefined}>
                      <input id={fieldId} name={field} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} required
                        value={text} aria-invalid={invalid || undefined} aria-describedby={`${fieldId}-range`}
                        onChange={event => edit(field, event.target.value)} />
                      <span aria-hidden="true">{unit}</span>
                    </div>
                    <button type="button" className="tool-button bmi-step" aria-label={c.increase(c[field])} aria-controls={fieldId}
                      disabled={current === null || current >= max} onClick={() => step(1)}>
                      <Plus size={17} aria-hidden="true" />
                    </button>
                  </div>
                  <p id={`${fieldId}-range`} className={invalid ? 'bmi-field-error' : 'tool-muted'} aria-live="polite">
                    {invalid ? c.invalid(range) : c.rangeHint(range)}
                  </p>
                </div>
              )
            })}
          </div>

          {canUseLatest ? (
            <div className="bmi-last">
              <div>
                <p className="tool-overline">{c.lastSaved}</p>
                <p className="tool-muted">{recordDate(latest.date)}</p>
              </div>
              <button type="button" className="tool-button" onClick={() => loadMeasurements(latest)}>
                <ArrowDownToLine size={16} aria-hidden="true" /> {c.useLast}
              </button>
            </div>
          ) : <p className="tool-muted bmi-preview-note"><ShieldCheck size={18} aria-hidden="true" />{c.previewNote}</p>}
          <p className={notice === 'loaded' ? 'tool-muted bmi-notice' : 'sr-only'} role="status">{notice === 'loaded' ? c.loaded : ''}</p>
        </form>

        <section className="tool-glass bmi-result" aria-labelledby={`${id}-result-title`}>
          <header className="bmi-panel-head">
            <div>
              <p className="tool-overline">{c.adult}</p>
              <h2 id={`${id}-result-title`} className="tool-section-title">{c.resultTitle}</h2>
            </div>
            <span className="bmi-medallion" aria-hidden="true"><Activity size={22} /></span>
          </header>

          <div className="bmi-gauge" data-band={result?.category}>
            <svg viewBox="0 0 320 166" aria-hidden="true" focusable="false">
              <path className="bmi-gauge-ticks" d="M 13 153 A 147 147 0 0 1 307 153" />
              {GAUGE_BANDS.map(({ category, path }) => <path key={category} data-band={category} className="bmi-gauge-arc" d={path} />)}
              {marker && <circle className="bmi-gauge-marker" cx={marker[0]} cy={marker[1]} r="8.5" />}
            </svg>
            <output className="bmi-reading" htmlFor={FIELDS.map(field => `${id}-${field}`).join(' ')} form={formId} aria-live="polite" aria-atomic="true">
              <span className="bmi-score" aria-hidden="true">{score ? `${score.belowCutoff ? '<' : ''}${scoreFormat.format(score.value)}` : '-'}</span>
              <span className="tool-overline" aria-hidden="true">{c.bmi}</span>
              <span className="sr-only">{score && result
                ? `${c.bmi}: ${score.belowCutoff ? c.below(scoreFormat.format(score.value)) : scoreFormat.format(score.value)}. ${c.categories[result.category].label}.`
                : c.noResult}</span>
            </output>
          </div>

          <div className="bmi-result-state">
            {result ? (
              <span className="tool-badge bmi-category-badge" data-band={result.category}>
                <span className="bmi-dot" aria-hidden="true" /> {c.categories[result.category].label}
              </span>
            ) : <p className="tool-muted">{c.noResult}</p>}
          </div>
          <p className="bmi-screening tool-muted">{c.screening}</p>

          <ul className="bmi-legend" role="list" aria-label={c.categoryScale}>
            {BMI_CATEGORIES.map((category, i) => (
              <li key={category} data-band={category} data-current={result?.category === category || undefined}>
                <span className="bmi-dot" aria-hidden="true" />
                <span className="bmi-legend-text"><strong>{c.categories[category].label}</strong><small>{ranges[i]}</small></span>
              </li>
            ))}
          </ul>

          <div className="bmi-save">
            {storageMessage && !reviewing && <p className="tool-alert" role="alert">{storageMessage}</p>}
            <button type="submit" form={formId} className="tool-button tool-primary" disabled={!result || blocked} aria-disabled={saved || undefined}>
              {saved ? <Check size={17} aria-hidden="true" /> : <BookmarkPlus size={17} aria-hidden="true" />}
              {saved ? c.savedButton : c.save}
            </button>
            <p className={notice === 'saved' && saved ? 'tool-muted bmi-notice' : 'sr-only'} role="status">{notice === 'saved' && saved ? c.saved : ''}</p>
          </div>
        </section>
      </div>

      {result && (
        <section className="tool-glass bmi-guidance" aria-labelledby={`${id}-guidance-title`} data-band={result.category}>
          <span className="bmi-medallion" aria-hidden="true"><HeartPulse size={22} /></span>
          <div>
            <h2 id={`${id}-guidance-title`} className="tool-section-title">{c.interpretation}</h2>
            <p className="tool-muted">{c.categories[result.category].summary}</p>
            <details>
              <summary className="tool-button bmi-summary">{c.recommendations}<ChevronDown size={16} aria-hidden="true" /></summary>
              <p className="tool-muted">{c.categories[result.category].note}</p>
            </details>
          </div>
        </section>
      )}

      <section className="tool-glass bmi-history" aria-labelledby={historyId}>
        <header className="bmi-panel-head">
          <div>
            <p className="tool-overline">{c.historyKicker}</p>
            <h2 id={historyId} className="tool-section-title" ref={historyHeading} tabIndex={-1}>{c.historyTitle}</h2>
          </div>
          <span className="bmi-medallion" aria-hidden="true"><History size={21} /></span>
        </header>

        {records.length ? (
          <>
            <div className="bmi-history-meta tool-muted">
              <span className="tool-badge">{countText(records.length)}</span>
              <span>{c.newestFirst}</span>
            </div>
            <ol className="bmi-records" role="list" id={`${id}-records`} ref={recordList}>
              {records.slice(0, visibleCount).map(record => {
                const recordRaw = rawBMI(record.weightKg, record.heightCm)
                const assessment = assessBMI(record.weightKg, record.heightCm) ?? record
                const value = bmiDisplayValue(assessment.bmi, recordRaw)
                const label = value.belowCutoff ? c.below(scoreFormat.format(value.value)) : scoreFormat.format(value.value)
                return (
                  <li className="bmi-record" key={record.id} tabIndex={-1}>
                    <div className="bmi-record-date">
                      {recordDate(record.date)}
                      <span className="tool-muted">{format.format(record.weightKg)} {c.units.weight.metric[0]} / {format.format(record.heightCm)} {c.units.height.metric[0]}</span>
                    </div>
                    <div className="bmi-record-score" data-band={assessment.category}>
                      <strong>{c.bmi} {label}</strong>
                      <span><span className="bmi-dot" aria-hidden="true" /> {c.categories[assessment.category].label}</span>
                    </div>
                    {recordRaw !== null && (
                      <button type="button" className="tool-button" aria-label={c.useDatedRecord(dateText(record.date))} onClick={() => loadMeasurements(record)}>
                        <ArrowDownToLine size={16} aria-hidden="true" /> {c.useRecord}
                      </button>
                    )}
                  </li>
                )
              })}
            </ol>
            <div className="bmi-history-actions">
              {records.length > visibleCount && (
                <button type="button" className="tool-button" aria-controls={`${id}-records`}
                  onClick={() => {
                    focusRecord.current = visibleCount
                    setVisibleCount(visibleCount + PAGE_SIZE)
                  }}>
                  <ArrowDown size={16} aria-hidden="true" /> {c.loadOlder}
                </button>
              )}
              <button type="button" className="tool-button bmi-clear" ref={clearButton} disabled={blocked}
                aria-controls={reviewId} aria-expanded={reviewing} onClick={() => reviewing ? dismissClear() : setClearSnapshot(history)}>
                <Trash2 size={16} aria-hidden="true" /> {c.clear}
              </button>
            </div>

            <div id={reviewId} className="bmi-clear-review" role="group" aria-labelledby={`${reviewId}-title`}
              aria-describedby={`${reviewId}-details`} hidden={!reviewing}
              onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); dismissClear() } }}>
              <h3 id={`${reviewId}-title`}>{c.clearTitle}</h3>
              <p id={`${reviewId}-details`} className="tool-muted">
                {c.clearDetails(countText(records.length))}{' '}
                {c.clearDates(
                  validDate(records[records.length - 1].date) ? dateOnly.format(records[records.length - 1].date) : c.missingDate,
                  validDate(records[0].date) ? dateOnly.format(records[0].date) : c.missingDate,
                )}
              </p>
              {storageMessage && reviewing && <p className="tool-alert" role="alert">{storageMessage}</p>}
              <div className="bmi-review-actions">
                <button type="button" className="tool-button" ref={cancelButton} onClick={dismissClear}>{c.cancel}</button>
                <button type="button" className="tool-button bmi-danger" onClick={confirmClear}>{c.confirmClear}</button>
              </div>
            </div>
          </>
        ) : (
          <p className="tool-muted bmi-history-empty">{blocked ? c.readError : c.empty}</p>
        )}
        <p className={notice === 'cleared' ? 'tool-muted bmi-notice' : 'sr-only'} role="status">{notice === 'cleared' ? c.cleared : ''}</p>
      </section>
    </div>
  )
}
