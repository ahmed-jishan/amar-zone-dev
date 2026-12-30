'use client'

import { History, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Loan } from '@/lib/types'
import { loanProgress } from '../ledger'
import { selectOutstandingLoans } from '../selectors'
import { formatCurrency, loanDueLabel } from '../utils'

type Actions = {
  onHistory: (loan: Loan) => void; onPayment: (loan: Loan) => void; onAddExtra: (loan: Loan) => void
  onEdit: (loan: Loan) => void; onDelete: (loan: Loan) => void; onSettle: (loan: Loan) => void
}

export default function LoansTab({ loans, currencySymbol, today, bn, onAdd, ...actions }: Actions & {
  loans: Loan[]; currencySymbol: string; today: string; bn: boolean; onAdd: () => void
}) {
  const active = loans.filter(loan => !loan.settled), settled = loans.filter(loan => loan.settled)
  const { given, taken } = selectOutstandingLoans(loans)
  const money = (value: number) => formatCurrency(value, currencySymbol, bn)
  const card = (loan: Loan) => <LoanCard key={loan.id} loan={loan} today={today} bn={bn} money={money} {...actions} />

  return <section className="space-y-3" aria-labelledby="mon-loans">
    <div className="mon-studio-card-head"><h2 className="mon-studio-card-title" id="mon-loans">{bn ? 'ঋণ' : 'Loans'}</h2>
      <button type="button" className="mon-studio-primary" onClick={onAdd}><Plus size={17} aria-hidden="true" />{bn ? 'ঋণ যোগ করুন' : 'Add loan'}</button></div>
    {loans.length > 0 && <dl className="mon-studio-card mon-loan-summary">
      <div><dt>{bn ? 'আমি পাব' : 'Owed to me'}</dt><dd className="mon-ledger-in">{money(given)}</dd></div>
      <div><dt>{bn ? 'আমাকে দিতে হবে' : 'I owe'}</dt><dd className="mon-ledger-out">{money(taken)}</dd></div>
    </dl>}
    {!active.length && <p className="mon-studio-card mon-studio-card-note">{bn ? 'চলমান কোনো ঋণ নেই। কাউকে ধার দিলে বা নিলে এখানে লিখুন।' : 'No open loans. Record money you lend or borrow here.'}</p>}
    {active.map(card)}
    {settled.length > 0 && <><h3 className="mon-studio-card-title pt-2">{bn ? 'শোধ হওয়া ঋণ' : 'Settled loans'}</h3>{settled.map(card)}</>}
  </section>
}

function LoanCard({ loan, today, bn, money, onHistory, onPayment, onAddExtra, onEdit, onDelete, onSettle }: Actions & {
  loan: Loan; today: string; bn: boolean; money: (value: number) => string
}) {
  const { principal, repaid, percent } = loanProgress(loan)
  const given = loan.direction === 'given'
  const due = loanDueLabel(loan, today, bn)
  // 99.6% repaid is not repaid.
  const share = loan.settled ? 100 : Math.min(99, Math.floor(percent))
  return <article className="mon-studio-card space-y-2">
    <div className="mon-studio-card-head">
      <div className="min-w-0"><h3 className="mon-studio-card-title" dir="auto">{loan.personName}</h3>
        <p className="mon-studio-card-note">{given ? (bn ? 'আমি ধার দিয়েছি' : 'I lent') : (bn ? 'আমি ধার নিয়েছি' : 'I borrowed')} {money(principal)}</p></div>
      <div className="text-right"><strong className={loan.settled ? '' : given ? 'mon-ledger-in' : 'mon-ledger-out'}>{loan.settled ? (bn ? 'শোধ হয়েছে' : 'Settled') : money(loan.currentBalance)}</strong>
        {!loan.settled && <p className="mon-studio-card-note">{given ? (bn ? 'পাব' : 'owed to me') : (bn ? 'দিতে হবে' : 'I owe')}</p>}</div>
    </div>
    {due && <p className={`mon-studio-card-note ${due.isOverdue ? 'font-bold !text-[var(--mon-expense)]' : ''}`}>{due.label}</p>}
    {!loan.settled && <><div className="mon-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></div>
      <p className="mon-studio-card-note">{money(repaid)} {bn ? 'শোধ হয়েছে' : 'repaid'} ({share.toLocaleString(bn ? 'bn-BD' : 'en-US')}%)</p></>}
    <div className="flex flex-wrap gap-2">
      {!loan.settled && <><button type="button" className="mon-studio-primary" onClick={() => onPayment(loan)}>{given ? (bn ? 'ফেরত পেয়েছি' : 'Money returned') : (bn ? 'শোধ করেছি' : 'I repaid')}</button>
        <button type="button" className="mon-studio-action" onClick={() => onSettle(loan)}>{given ? (bn ? 'পুরোটা পেয়েছি' : 'Returned in full') : (bn ? 'পুরোটা শোধ' : 'Repaid in full')}</button></>}
      <button type="button" className="mon-studio-action" onClick={() => onAddExtra(loan)}>{given ? (bn ? 'আরও ধার দিয়েছি' : 'Lend more') : (bn ? 'আরও ধার নিয়েছি' : 'Borrow more')}</button>
      <button type="button" className="mon-studio-action" onClick={() => onHistory(loan)}><History size={16} aria-hidden="true" />{bn ? 'ইতিহাস' : 'History'}</button>
      <button type="button" className="mon-studio-action" aria-label={`${bn ? 'তথ্য বদলান' : 'Edit loan'}: ${loan.personName}`} onClick={() => onEdit(loan)}><Pencil size={16} aria-hidden="true" /></button>
      <button type="button" className="mon-studio-action" aria-label={`${bn ? 'ঋণ সরান' : 'Remove loan'}: ${loan.personName}`} onClick={() => onDelete(loan)}><Trash2 size={16} aria-hidden="true" /></button>
    </div>
  </article>
}
