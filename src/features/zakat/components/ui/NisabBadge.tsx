'use client'

// ── Live Nisab Threshold Badge ──

import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { useZakatStore } from '../../store/zakatStore'
import { formatBDT, priceSourceLabel } from '../../types'

export default function NisabBadge() {
  const { results, inputs } = useZakatStore()
  const bn = useSettingsStore(s => s.language === 'bn')

  if (!results) return null

  const method = inputs.nisabMethod === 'gold' ? (bn ? 'স্বর্ণের নিসাব' : 'Gold Nisab') : (bn ? 'রূপার নিসাব' : 'Silver Nisab')
  const threshold = results.selectedNisabThreshold

  return (
    <div className="zk-nisab-badge">
      <div className="zk-nisab-dot" />
      <div>
        <span className="zk-nisab-label">{method} · {priceSourceLabel(results.calculationSource, bn)}</span>
        <span className="zk-nisab-value">{threshold > 0 ? formatBDT(threshold) : (bn ? 'দাম প্রয়োজন' : 'Rate needed')}</span>
      </div>
    </div>
  )
}
