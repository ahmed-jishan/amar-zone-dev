'use client'

import { useState, useRef, useCallback } from 'react'
import { CATEGORY_META } from '../constants'
import { formatCurrency, toLocalDateISO, todayISO } from '../utils'
import type { MoneySortMode, Transaction } from '@/lib/types'
import { transactionPage, TRANSACTION_PAGE_SIZE } from '../transactionList'
import { useMoneyHaptics } from '../hooks/useMoneyHaptics'

function transactionGroup(date: string) {
  const today = todayISO()
  const yesterdayDate = new Date()
  yesterdayDate.setDate(yesterdayDate.getDate() - 1)
  const yesterday = toLocalDateISO(yesterdayDate)
  if (date === today) return 'Today'
  if (date === yesterday) return 'Yesterday'
  return date
}

// ─── Swipe-to-Delete Row ───
function SwipeableRow({
  txn,
  index,
  currency_symbol,
  language,
  onDelete,
  onEdit,
}: {
  txn: Transaction
  index: number
  currency_symbol: string
  language: string
  onDelete: (id: string) => void
  onEdit: (txn: Transaction) => void
}) {
  const [swiped, setSwiped] = useState(false)
  const touchStart = useRef(0)
  const haptics = useMoneyHaptics()
  const m = CATEGORY_META[txn.category] || CATEGORY_META.other
  const isIncome = txn.type === 'income'

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStart.current = e.touches[0].clientX
  }, [])

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    const deltaX = e.changedTouches[0].clientX - touchStart.current
    if (deltaX < -40) {
      setSwiped(true)
      haptics.tapMedium()
    } else if (deltaX > 40) {
      setSwiped(false)
    }
  }, [haptics])

  const handleDelete = useCallback(() => {
    setSwiped(false)
    onDelete(txn.id)
  }, [txn.id, onDelete])

  return (
    <div className="mon-swipe-row">
      <div className={`swipe-content ${swiped ? 'swiped' : ''}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="flex items-center gap-3 p-3 rounded-[var(--mon-radius-lg)] transition-all duration-200 hover:border-[var(--mon-border-hover)] group"
          style={{ background: 'var(--mon-surface-1)', border: '1px solid var(--mon-border)', animation: `mon-slide-up 350ms ease-out ${Math.min(index, 4) * 20}ms both` }}
          onClick={() => onEdit(txn)}
        >
          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg flex-shrink-0" style={{ background: m.bg }}>{m.icon}</div>
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-semibold truncate" style={{ color: 'var(--mon-text-1)' }}>{txn.note || (language === 'bn' ? m.labelBn : m.labelEn)}</p>
            <p className="text-[11px]" style={{ color: 'var(--mon-text-3)' }}>{txn.date} / {language === 'bn' ? m.labelBn : m.labelEn}</p>
          </div>
          <div className="text-right">
            <p className="text-[15px] font-bold" style={{ color: isIncome ? 'var(--mon-income)' : 'var(--mon-expense)' }}>
              {isIncome ? '+' : '-'}{formatCurrency(txn.amount, currency_symbol)}
            </p>
          </div>
          <button onClick={(e) => { e.stopPropagation(); handleDelete() }} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg text-[var(--mon-text-3)] hover:text-[var(--mon-expense)] hover:bg-[var(--mon-expense-bg)] transition-all" aria-label="Delete transaction">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
          </button>
        </div>
      </div>
      <div className="swipe-delete-action" onClick={handleDelete}>
        Delete
      </div>
    </div>
  )
}

export default function TransactionsTab({ t, transactions, sort, hasDateFilter, currency_symbol, walletCurrencies, language, onDelete, onBulkDelete, onEdit }: {
  t: Record<string, string>; transactions: Transaction[]; sort: MoneySortMode; hasDateFilter: boolean; currency_symbol: string; language: string;
  walletCurrencies?: ReadonlyMap<string, string>;
  onDelete: (id: string) => void; onBulkDelete: (ids: string[]) => boolean; onEdit: (txn: Transaction) => void
}) {
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const { current, start, visible } = transactionPage(transactions, page)
  const selectedVisible = visible.filter(txn => selected.includes(txn.id)).map(txn => txn.id)
  const symbolFor = (txn: Transaction) => walletCurrencies ? `${walletCurrencies.get(txn.walletId ?? '') ?? 'Currency unknown:'} ` : currency_symbol
  const groupedTxns = new Map<string, Transaction[]>()
  for (const txn of visible) {
    const label = sort === 'date' ? transactionGroup(txn.date?.slice(0, 10) || 'Undated') : ''
    const group = groupedTxns.get(label) ?? []
    group.push(txn)
    groupedTxns.set(label, group)
  }

  return (
    <div className="space-y-4 animate-[mon-slide-up_400ms_ease-out]">
      <div className="flex items-center gap-3 text-xs">
        <button type="button" className="mon-btn mon-btn-ghost" onClick={() => { setSelecting(!selecting); setSelected([]) }}>{selecting ? t.cancel : 'Select transactions'}</button>
        {selecting && <button type="button" className="mon-btn text-[var(--mon-expense)]" disabled={!selectedVisible.length} onClick={() => {
          if (onBulkDelete(selectedVisible)) { setSelecting(false); setSelected([]) }
        }}>Delete selected ({selectedVisible.length})</button>}
      </div>
      <p aria-live="polite" className="text-[12px]" style={{ color: 'var(--mon-text-3)' }}>
        Showing {visible.length ? start + 1 : 0} to {start + visible.length} of {transactions.length} transactions {hasDateFilter ? 'in the selected dates' : 'across all dates'}.
      </p>
      {transactions.length > TRANSACTION_PAGE_SIZE && <nav aria-label="Transaction pages" className="flex gap-2 text-sm">
        <button className="mon-btn mon-btn-ghost" type="button" disabled={current === 0} onClick={() => { setPage(current - 1); setSelected([]) }}>Previous page</button>
        <button className="mon-btn mon-btn-ghost" type="button" disabled={start + visible.length >= transactions.length} onClick={() => { setPage(current + 1); setSelected([]) }}>Show next {Math.min(TRANSACTION_PAGE_SIZE, transactions.length - start - visible.length) || 'page'}</button>
      </nav>}

      {transactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <div className="w-16 h-16 rounded-[var(--mon-radius-xl)] flex items-center justify-center text-2xl mb-4 animate-[mon-float_4s_ease-in-out_infinite]"
            style={{ background: 'var(--mon-surface-2)', border: '1px solid var(--mon-border)' }}>$</div>
          <p className="text-[15px] font-semibold" style={{ color: 'var(--mon-text-2)' }}>{t.emptyTx}</p>
          <p className="text-[13px] mt-1" style={{ color: 'var(--mon-text-3)' }}>{t.emptySub}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {Array.from(groupedTxns).map(([group, txns]) => (
            <section key={group} className="space-y-2">
              {group && <p className="px-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--mon-text-3)' }}>{group}</p>}
              {txns.map((txn: Transaction, i: number) => (
                selecting ? <label key={txn.id} className="flex items-center gap-3 rounded-lg bg-[var(--mon-surface-1)] p-3 text-sm">
                  <input type="checkbox" checked={selected.includes(txn.id)} onChange={e => setSelected(e.target.checked ? [...selected, txn.id] : selected.filter(id => id !== txn.id))} />
                  <span>{txn.note || txn.category}: {formatCurrency(txn.amount, symbolFor(txn))}</span>
                </label> : <SwipeableRow
                  key={txn.id}
                  txn={txn}
                  index={i}
                  currency_symbol={symbolFor(txn)}
                  language={language}
                  onDelete={onDelete}
                  onEdit={onEdit}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
