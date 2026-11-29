'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { todayISO } from '../utils'
import { parseMoneyInput } from '../ledger'
import type { Wallet } from '@/lib/types'

export default function AddLoanModal({ onClose, onAdd, translations: t, wallets, selectedWalletId }: any) {
  const [mounted, setMounted] = useState(false)
  const [personName, setPersonName] = useState('')
  const [amount, setAmount] = useState('')
  const [direction, setDirection] = useState<'given' | 'taken'>('given')
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [walletId, setWalletId] = useState(selectedWalletId || wallets[0]?.id || '')
  const [error, setError] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const reason = onAdd({
      personName: personName.trim(),
      amount: parseMoneyInput(amount),
      walletId,
      direction,
      date: todayISO(),
      dueDate: dueDate || undefined,
      note: note || undefined,
    })
    if (reason) setError(reason)
    else onClose()
  }

  useEffect(() => {
    setMounted(true)
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex min-h-[100dvh] items-center justify-center p-4 animate-[mon-fade-in_150ms_ease-out]" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div role="dialog" aria-modal="true" aria-label={t.addLoan} className="relative w-full max-w-[420px] max-h-[calc(100dvh-2rem)] rounded-[var(--mon-radius-2xl)] overflow-hidden animate-[mon-scale-in_200ms_ease-out] mon-glass shadow-[var(--mon-shadow-lg)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--mon-border)' }}>
          <h3 className="text-[16px] font-bold" style={{ color: 'var(--mon-text-1)' }}>{t.addLoan}</h3>
          <button onClick={onClose} aria-label="Close" data-back-dismiss className="p-1.5 rounded-lg text-[var(--mon-text-3)] hover:text-[var(--mon-text-1)] hover:bg-[var(--mon-surface-hover)] transition-all">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {/* Direction */}
          <div className="flex p-1 rounded-[var(--mon-radius-lg)]" style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)' }}>
            {(['given', 'taken'] as const).map((d) => (
              <button key={d} type="button" onClick={() => setDirection(d)}
                className={`flex-1 py-2 rounded-md text-[13px] font-semibold transition-all ${direction === d ? 'text-white shadow-sm' : 'text-[var(--mon-text-3)]'}`}
                style={direction === d ? { background: d === 'given' ? 'var(--mon-income)' : 'var(--mon-expense)' } : {}}
              >
                {(t as any)[d]}
              </button>
            ))}
          </div>

          {/* Person Name */}
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--mon-text-3)' }}>{t.personName}</label>
            <input type="text" value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="e.g. John Doe" autoFocus
              className="w-full px-3 py-2.5 rounded-[var(--mon-radius-lg)] text-[15px] font-semibold outline-none"
              style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)', color: 'var(--mon-text-1)' }}
            />
          </div>

          {/* Amount */}
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--mon-text-3)' }}>{t.amount}</label>
            <div className="flex items-center gap-2 px-3 py-2.5 rounded-[var(--mon-radius-lg)]" style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)' }}>
              <span className="text-[18px] font-light" style={{ color: 'var(--mon-text-3)' }}>{wallets.find((w: Wallet) => w.id === walletId)?.currency}</span>
              <input type="text" inputMode="decimal" aria-label={t.amount} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00"
                className="flex-1 bg-transparent text-[20px] font-bold outline-none" style={{ color: 'var(--mon-text-1)' }}
              />
            </div>
          </div>

          <label className="block text-sm">{direction === 'given' ? 'Lend from wallet' : 'Receive into wallet'}
            <select className="mt-1 w-full rounded-md bg-[var(--mon-surface-2)] p-2" value={walletId} onChange={e => setWalletId(e.target.value)}>
              {wallets.map((w: Wallet) => <option key={w.id} value={w.id}>{w.name} ({w.currency})</option>)}
            </select>
          </label>
          {/* Due Date & Note */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--mon-text-3)' }}>{t.dueDate}</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--mon-radius-lg)] text-[14px] outline-none"
                style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)', color: 'var(--mon-text-1)' }}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wide block mb-1.5" style={{ color: 'var(--mon-text-3)' }}>{t.note}</label>
              <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional"
                className="w-full px-3 py-2 rounded-[var(--mon-radius-lg)] text-[14px] outline-none"
                style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)', color: 'var(--mon-text-1)' }}
              />
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-[var(--mon-expense)]">{error}</p>}
          <button type="submit" disabled={!personName.trim() || !amount}
            className="w-full py-3 rounded-[var(--mon-radius-xl)] text-[15px] font-bold text-white transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, var(--mon-gold), var(--mon-gold-2))', boxShadow: '0 4px 20px var(--mon-gold-glow)' }}
          >
            {t.save}
          </button>
        </form>
      </div>
    </div>,
    document.body
  )
}
