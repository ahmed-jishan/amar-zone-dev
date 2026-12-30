'use client'

import { useId, useState, type FormEvent } from 'react'
import type { Loan } from '@/lib/types'
import type { MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import MoneyDialog from './MoneyDialog'

export default function EditLoanModal({ loan, bn, onClose, onSave }: {
  loan: Loan; bn: boolean; onClose: () => void; onSave: (id: string, updates: Pick<Loan, 'personName' | 'note' | 'dueDate'>) => MoneyResult
}) {
  const form = useId()
  const [personName, setPersonName] = useState(loan.personName)
  const [note, setNote] = useState(loan.note || '')
  const [dueDate, setDueDate] = useState(loan.dueDate || '')
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = onSave(loan.id, { personName: personName.trim(), note: note.trim() || undefined, dueDate: dueDate || undefined })
    if (reason) setError(moneyReason(reason, bn))
    else onClose()
  }

  return <MoneyDialog title={bn ? 'ঋণের তথ্য বদলান' : 'Edit loan details'}
    subtitle={bn ? 'টাকার অঙ্ক বদলাতে শোধ বা নতুন ধারের এন্ট্রি যোগ করুন।' : 'To change the amount, record a repayment or a further loan.'}
    onDismiss={onClose} initialFocus="[data-loan-name]" footer={<>
      <button type="button" className="mon-dialog-neutral" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="submit" className="mon-dialog-primary" form={form}>{bn ? 'সেভ করুন' : 'Save changes'}</button>
    </>}>
    <form id={form} className="mon-entry-form" onSubmit={submit} noValidate>
      <label className="mon-dialog-field">{bn ? 'ব্যক্তির নাম' : 'Person'}<input data-loan-name maxLength={120} value={personName} onChange={e => setPersonName(e.target.value)} /></label>
      <label className="mon-dialog-field">{bn ? 'শেষ তারিখ (ঐচ্ছিক)' : 'Due date (optional)'}<input type="date" min={loan.date.slice(0, 10)} value={dueDate} onChange={e => setDueDate(e.target.value)} /></label>
      <label className="mon-dialog-field">{bn ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}<input value={note} onChange={e => setNote(e.target.value)} /></label>
      {error && <p role="alert" className="mon-entry-error">{error}</p>}
    </form>
  </MoneyDialog>
}
