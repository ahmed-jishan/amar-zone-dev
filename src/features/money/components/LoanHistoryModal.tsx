'use client'

import type { Loan } from '@/lib/types'
import { loanProgress } from '../ledger'
import { formatCurrency } from '../utils'
import MoneyDialog from './MoneyDialog'

/** Every line says who paid whom. Colour follows cash: green came in, red went out. */
export default function LoanHistoryModal({ loan, bn, currencySymbol, onClose }: { loan: Loan; bn: boolean; currencySymbol: string; onClose: () => void }) {
  const { principal, repaid } = loanProgress(loan)
  const given = loan.direction === 'given'
  const money = (value: number) => formatCurrency(value, currencySymbol, bn)
  const rows = [{ id: 'start', type: 'added' as const, amount: loan.initialAmount, date: loan.date, note: loan.note, balanceAfter: loan.initialAmount }, ...loan.entries].reverse()
  const label = (type: 'added' | 'repaid') => type === 'added'
    ? given ? (bn ? 'আমি ধার দিয়েছি' : 'I lent') : (bn ? 'আমি ধার নিয়েছি' : 'I borrowed')
    : given ? (bn ? 'আমাকে ফেরত দিয়েছে' : 'Returned to me') : (bn ? 'আমি শোধ করেছি' : 'I repaid')

  return <MoneyDialog title={loan.personName} subtitle={bn ? 'ঋণের পুরো হিসাব' : 'Full loan history'} onDismiss={onClose}>
    <dl className="mon-loan-summary">
      <div><dt>{given ? (bn ? 'মোট দিয়েছি' : 'Total lent') : (bn ? 'মোট নিয়েছি' : 'Total borrowed')}</dt><dd>{money(principal)}</dd></div>
      <div><dt>{bn ? 'শোধ হয়েছে' : 'Repaid'}</dt><dd>{money(repaid)}</dd></div>
      <div><dt>{bn ? 'এখনও বাকি' : 'Outstanding'}</dt><dd>{money(loan.currentBalance)}</dd></div>
    </dl>
    <ul className="mon-studio-removal">
      {rows.map(row => {
        const incoming = given === (row.type === 'repaid')
        return <li key={row.id}>
          <div><strong>{label(row.type)}</strong><span><time dateTime={row.date.slice(0, 10)}>{row.date.slice(0, 10)}</time>{row.note && ` · ${row.note}`}</span></div>
          <div className="text-right"><b className={incoming ? 'mon-ledger-in' : 'mon-ledger-out'}>{incoming ? '+' : '−'}{money(row.amount)}</b>
            <span>{bn ? 'এরপর বাকি' : 'Left after'} {money(row.balanceAfter)}</span></div>
        </li>
      })}
    </ul>
  </MoneyDialog>
}
