'use client'

import { useId, useState, type FormEvent } from 'react'
import type { Loan, Wallet } from '@/lib/types'
import { parseMoneyInput, type MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import { formatCurrency, todayISO } from '../utils'
import MoneyDialog from './MoneyDialog'

type Props = {
  bn: boolean; wallets: Wallet[]; selectedWalletId?: string; onClose: () => void
  onAdd: (loan: Pick<Loan, 'personName' | 'amount' | 'direction' | 'date' | 'dueDate' | 'note' | 'walletId'>) => MoneyResult
}

export default function AddLoanModal({ bn, wallets, selectedWalletId, onClose, onAdd }: Props) {
  const form = useId()
  const today = todayISO()
  const [direction, setDirection] = useState<Loan['direction']>('given')
  const [personName, setPersonName] = useState('')
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState(selectedWalletId || wallets[0]?.id || '')
  const [date, setDate] = useState(today)
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const wallet = wallets.find(item => item.id === walletId)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = onAdd({ personName: personName.trim(), amount: parseMoneyInput(amount), walletId, direction, date, dueDate: dueDate || undefined, note: note.trim() || undefined })
    if (reason) setError(moneyReason(reason, bn))
    else onClose()
  }

  return <MoneyDialog title={bn ? 'ঋণ যোগ করুন' : 'Add loan'} onDismiss={onClose} initialFocus="[data-loan-name]" footer={<>
    <button type="button" className="mon-dialog-neutral" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
    <button type="submit" className="mon-dialog-primary" form={form}>{bn ? 'সেভ করুন' : 'Save loan'}</button>
  </>}>
    <form id={form} className="mon-entry-form" onSubmit={submit} noValidate>
      <div role="group" aria-label={bn ? 'ঋণের ধরন' : 'Loan direction'} className="mon-entry-type">
        {(['given', 'taken'] as const).map(value => <button key={value} type="button" aria-pressed={direction === value} onClick={() => setDirection(value)}>
          {value === 'given' ? (bn ? 'ধার দিয়েছি' : 'I lent') : (bn ? 'ধার নিয়েছি' : 'I borrowed')}
        </button>)}
      </div>
      <label className="mon-dialog-field">{bn ? 'ব্যক্তির নাম' : 'Person'}
        <input data-loan-name maxLength={120} value={personName} onChange={e => setPersonName(e.target.value)} /></label>
      <label className="mon-dialog-field">{bn ? 'অঙ্ক' : 'Amount'}{wallet && ` (${wallet.currency})`}
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label className="mon-dialog-field">{direction === 'given' ? (bn ? 'যে ওয়ালেট থেকে দিয়েছি' : 'Paid from wallet') : (bn ? 'যে ওয়ালেটে পেয়েছি' : 'Received into wallet')}
        <select value={walletId} onChange={e => setWalletId(e.target.value)}>
          {wallets.map(item => <option key={item.id} value={item.id}>{item.name} ({item.currency})</option>)}
        </select></label>
      {wallet && <p className="mon-entry-hint">{direction === 'given'
        ? (bn ? `${wallet.name} থেকে এই টাকা কমবে। এখন আছে ${formatCurrency(wallet.balance, `${wallet.currency} `, bn)}।` : `This lowers ${wallet.name}, which now has ${formatCurrency(wallet.balance, `${wallet.currency} `)}.`)
        : (bn ? `${wallet.name} ওয়ালেটে এই টাকা যোগ হবে। এটি আয় হিসেবে ধরা হবে না।` : `This is added to ${wallet.name}. It is not counted as income.`)}</p>}
      <div className="mon-entry-fields">
        <label className="mon-dialog-field">{bn ? 'ঋণের তারিখ' : 'Loan date'}<input type="date" max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="mon-dialog-field">{bn ? 'শেষ তারিখ (ঐচ্ছিক)' : 'Due date (optional)'}<input type="date" min={date} value={dueDate} onChange={e => setDueDate(e.target.value)} /></label>
      </div>
      <label className="mon-dialog-field">{bn ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}<input value={note} onChange={e => setNote(e.target.value)} /></label>
      {error && <p role="alert" className="mon-entry-error">{error}</p>}
    </form>
  </MoneyDialog>
}
