'use client'

import { useId, useState, type FormEvent } from 'react'
import type { Loan, Wallet } from '@/lib/types'
import { cents, parseMoneyInput, type MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import { formatCurrency, todayISO } from '../utils'
import MoneyDialog from './MoneyDialog'

export default function LoanEntryModal({ loan, type, full, wallet, bn, onClose, onSubmit }: {
  loan: Loan; type: 'repay' | 'add'; full?: boolean; wallet?: Wallet; bn: boolean; onClose: () => void
  onSubmit: (loanId: string, kind: 'added' | 'repaid', amount: number, note: string, date: string) => MoneyResult
}) {
  const form = useId()
  const today = todayISO()
  const [amount, setAmount] = useState(full ? String(loan.currentBalance) : '')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const repay = type === 'repay'
  const incoming = (loan.direction === 'given') === repay
  const symbol = wallet ? `${wallet.currency} ` : ''
  const money = (value: number) => formatCurrency(value, symbol, bn)
  const title = repay ? (incoming ? (bn ? 'ফেরত পেয়েছি' : 'Record money returned to me') : (bn ? 'শোধ করেছি' : 'Record my repayment'))
    : incoming ? (bn ? 'আরও ধার নিয়েছি' : 'Borrow more') : (bn ? 'আরও ধার দিয়েছি' : 'Lend more')
  const units = cents(parseMoneyInput(amount))
  const left = (cents(loan.currentBalance) + (repay ? -units : units)) / 100

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = onSubmit(loan.id, repay ? 'repaid' : 'added', parseMoneyInput(amount), note.trim(), date)
    if (reason) setError(moneyReason(reason, bn))
    else onClose()
  }

  return <MoneyDialog title={title} subtitle={`${loan.personName} · ${bn ? 'এখনও বাকি' : 'Outstanding'} ${money(loan.currentBalance)}`}
    onDismiss={onClose} initialFocus="[data-loan-amount]" footer={<>
      <button type="button" className="mon-dialog-neutral" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="submit" className="mon-dialog-primary" form={form} disabled={!wallet}>{bn ? 'সেভ করুন' : 'Save entry'}</button>
    </>}>
    <form id={form} className="mon-entry-form" onSubmit={submit} noValidate>
      <label className="mon-dialog-field">{bn ? 'অঙ্ক' : 'Amount'}{wallet && ` (${wallet.currency})`}
        <input data-loan-amount inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); setError('') }} /></label>
      {repay && loan.currentBalance > 0 && <button type="button" className="mon-dialog-neutral justify-self-start" onClick={() => { setAmount(String(loan.currentBalance)); setError('') }}>
        {bn ? 'পুরোটা' : 'Full amount'}: {money(loan.currentBalance)}</button>}
      {units > 0 && left >= 0 && <p className="mon-entry-hint" role="status">{bn ? 'সেভ করার পর বাকি থাকবে' : 'Outstanding after saving'}: {money(left)}</p>}
      <p className="mon-entry-hint">{wallet
        ? incoming ? (bn ? `টাকা ${wallet.name} ওয়ালেটে যোগ হবে।` : `The money is added to ${wallet.name}.`) : (bn ? `টাকা ${wallet.name} ওয়ালেট থেকে কমবে।` : `The money is taken from ${wallet.name}.`)
        : (bn ? 'মূল ওয়ালেটটি পাওয়া যাচ্ছে না।' : 'The original wallet is unavailable.')}</p>
      <div className="mon-entry-fields">
        <label className="mon-dialog-field">{bn ? 'তারিখ' : 'Date'}<input type="date" min={loan.date.slice(0, 10)} max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="mon-dialog-field">{bn ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}<input value={note} onChange={e => setNote(e.target.value)} /></label>
      </div>
      {error && <p role="alert" className="mon-entry-error">{error}</p>}
    </form>
  </MoneyDialog>
}
