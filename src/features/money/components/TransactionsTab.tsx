'use client'

import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Pencil, Trash2 } from 'lucide-react'
import { CATEGORY_META } from '../constants'
import { formatCurrency, parseLocalDate, toLocalDateISO, todayISO } from '../utils'
import type { MoneySortMode, Transaction, Wallet } from '@/lib/types'
import { transactionPage, TRANSACTION_PAGE_SIZE } from '../transactionList'
import { managedPosting } from '../ledger'

function transactionGroup(date: string, bn: boolean) {
  const today = todayISO()
  const yesterdayDate = new Date()
  yesterdayDate.setDate(yesterdayDate.getDate() - 1)
  const yesterday = toLocalDateISO(yesterdayDate)
  if (date === today) return bn ? 'আজ' : 'Today'
  if (date === yesterday) return bn ? 'গতকাল' : 'Yesterday'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return bn ? 'তারিখ নেই' : 'No date'
  return parseLocalDate(date).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

function LedgerRow({
  txn,
  currency_symbol,
  wallet,
  bn,
  onDelete,
  onEdit,
}: {
  txn: Transaction
  currency_symbol: string
  wallet?: Wallet
  bn: boolean
  onDelete: (id: string) => void
  onEdit: (txn: Transaction) => void
}) {
  const m = CATEGORY_META[txn.category] || CATEGORY_META.other
  const isIncome = txn.type === 'income'
  const category = bn ? m.labelBn : m.labelEn
  const name = txn.note || category
  const managed = managedPosting(txn)
  const removable = txn.tags?.[0] !== 'loan' && txn.tags?.[0] !== 'savings-goal'
  const status = txn.status === 'pending' ? (bn ? 'অপেক্ষমাণ' : 'Pending') : txn.status === 'cancelled' ? (bn ? 'বাতিল' : 'Cancelled') : (bn ? 'রেকর্ড করা' : 'Recorded')
  return <article className="mon-studio-entry">
    <span className={isIncome ? 'mon-ledger-in' : 'mon-ledger-out'} aria-hidden="true">{isIncome ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</span>
    <div className="mon-studio-entry-copy"><h3 dir="auto">{name}</h3><p><time dateTime={txn.date.slice(0, 10)}>{txn.date.slice(0, 10)}</time> · {category} · {wallet?.name ?? (bn ? 'ওয়ালেট অজানা' : 'Wallet unknown')} · {status}</p></div>
    <strong className={isIncome ? 'mon-ledger-in' : 'mon-ledger-out'}>{isIncome ? '+' : '−'}{formatCurrency(txn.amount, currency_symbol, bn)}</strong>
    <div className="mon-studio-entry-actions">
      {!managed && <button type="button" className="mon-studio-action" aria-label={`${bn ? 'এডিট করুন' : 'Edit transaction'}: ${name}`} onClick={() => onEdit(txn)}><Pencil size={16} aria-hidden="true" /></button>}
      {removable && <button type="button" className="mon-studio-action" aria-label={`${bn ? 'সরান' : 'Delete transaction'}: ${name}`} onClick={() => onDelete(txn.id)}><Trash2 size={17} aria-hidden="true" /></button>}
      {managed && !removable && <span className="mon-studio-card-note">{bn ? 'সংযুক্ত এন্ট্রি' : 'Linked entry'}</span>}
    </div>
  </article>
}

export default function TransactionsTab({ t, transactions, sort, hasDateFilter, hasFilters, currency_symbol, walletCurrencies, walletMap, language, onDelete, onBulkDelete, onEdit }: {
  t: Record<string, string>; transactions: Transaction[]; sort: MoneySortMode; hasDateFilter: boolean; currency_symbol: string; language: string;
  hasFilters?: boolean; walletMap?: ReadonlyMap<string, Wallet>;
  walletCurrencies?: ReadonlyMap<string, string>;
  onDelete: (id: string) => void; onBulkDelete: (ids: string[]) => boolean; onEdit: (txn: Transaction) => void
}) {
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const bn = language === 'bn'
  const { current, start, visible } = transactionPage(transactions, page)
  const selectedVisible = visible.filter(txn => selected.includes(txn.id)).map(txn => txn.id)
  const symbolFor = (txn: Transaction) => walletCurrencies ? `${walletCurrencies.get(txn.walletId ?? '') ?? (bn ? 'মুদ্রা অজানা:' : 'Currency unknown:')} ` : currency_symbol
  const groupedTxns = new Map<string, Transaction[]>()
  for (const txn of visible) {
    const label = sort === 'date' ? transactionGroup(txn.date?.slice(0, 10) || 'Undated', bn) : ''
    const group = groupedTxns.get(label) ?? []
    group.push(txn)
    groupedTxns.set(label, group)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" className="mon-studio-action" aria-pressed={selecting} onClick={() => { setSelecting(!selecting); setSelected([]) }}>{selecting ? t.cancel : bn ? 'লেনদেন বাছুন' : 'Select transactions'}</button>
        {selecting && <button type="button" className="mon-studio-action text-[var(--mon-expense)]" disabled={!selectedVisible.length} onClick={() => {
          if (onBulkDelete(selectedVisible)) { setSelecting(false); setSelected([]) }
        }}>{bn ? 'বাছাই করা এন্ট্রি সরান' : 'Delete selected'} ({selectedVisible.length})</button>}
      </div>
      <p aria-live="polite" className="text-[12px]" style={{ color: 'var(--mon-text-3)' }}>
        {bn ? `${transactions.length.toLocaleString('bn-BD')}টি লেনদেনের ${(visible.length ? start + 1 : 0).toLocaleString('bn-BD')}–${(start + visible.length).toLocaleString('bn-BD')} দেখানো হচ্ছে, ${hasDateFilter ? 'বাছাই করা তারিখে' : 'সব তারিখ মিলিয়ে'}।`
          : <>Showing {visible.length ? start + 1 : 0} to {start + visible.length} of {transactions.length} transactions {hasDateFilter ? 'in the selected dates' : 'across all dates'}.</>}
      </p>
      {transactions.length > TRANSACTION_PAGE_SIZE && <nav aria-label={bn ? 'লেনদেনের পাতা' : 'Transaction pages'} className="flex gap-2 text-sm">
        <button className="mon-btn mon-btn-ghost" type="button" disabled={current === 0} onClick={() => { setPage(current - 1); setSelected([]) }}>{bn ? 'আগের পাতা' : 'Previous page'}</button>
        <button className="mon-btn mon-btn-ghost" type="button" disabled={start + visible.length >= transactions.length} onClick={() => { setPage(current + 1); setSelected([]) }}>{bn ? 'পরের পাতা' : <>Show next {Math.min(TRANSACTION_PAGE_SIZE, transactions.length - start - visible.length) || 'page'}</>}</button>
      </nav>}

      {transactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center">
          <p className="text-[15px] font-semibold" style={{ color: 'var(--mon-text-2)' }}>{hasFilters ? (bn ? 'ফিল্টারে কোনো এন্ট্রি মেলেনি।' : 'No entries match your filters.') : t.emptyTx}</p>
          <p className="text-[13px] mt-1" style={{ color: 'var(--mon-text-3)' }}>{hasFilters ? (bn ? 'অন্য খোঁজ বা তারিখ চেষ্টা করুন।' : 'Try a different search or date.') : t.emptySub}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {Array.from(groupedTxns).map(([group, txns]) => (
            <section key={group} className="space-y-2">
              {group && <p className="px-1 text-[12px] font-bold uppercase tracking-wide" style={{ color: 'var(--mon-text-3)' }}>{group}</p>}
              {txns.map((txn: Transaction) => (
                selecting ? <label key={txn.id} className="flex items-center gap-3 rounded-lg bg-[var(--mon-surface-1)] p-3 text-sm">
                  <input type="checkbox" checked={selected.includes(txn.id)} onChange={e => setSelected(e.target.checked ? [...selected, txn.id] : selected.filter(id => id !== txn.id))} />
                  <span>{txn.note || (bn ? CATEGORY_META[txn.category]?.labelBn : CATEGORY_META[txn.category]?.labelEn) || txn.category}: {txn.type === 'income' ? '+' : '−'}{formatCurrency(txn.amount, symbolFor(txn), bn)}</span>
                </label> : <LedgerRow
                  key={txn.id}
                  txn={txn}
                  currency_symbol={symbolFor(txn)}
                  wallet={walletMap?.get(txn.walletId ?? '')}
                  bn={bn}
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
