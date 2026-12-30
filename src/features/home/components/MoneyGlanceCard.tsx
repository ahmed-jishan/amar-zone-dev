'use client'

import { moneyLocale } from '@/features/money/utils'
import { useMemo } from 'react'
import Link from 'next/link'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { useSettingsStore } from '@/features/settings/store/settingsStore'
import { selectTodayMoney } from '../today'

export default function MoneyGlanceCard({ bn, today }: { bn: boolean; today: string }) {
  const transactions = useMoneyStore((s) => s.transactions)
  const wallets = useMoneyStore((s) => s.wallets)
  const budgets = useMoneyStore((s) => s.budgets)
  const currency = useSettingsStore((s) => s.currency)
  const { daily, count, unassigned, budget } = useMemo(() => selectTodayMoney(transactions, wallets, budgets, today, currency), [transactions, wallets, budgets, today, currency])
  const locale = bn ? 'bn-BD' : 'en-BD'
  const amount = (n: number, code: string) => n.toLocaleString(moneyLocale(code, bn), { style: 'currency', currency: code, currencyDisplay: code === 'BDT' ? 'narrowSymbol' : 'code', minimumFractionDigits: 0, maximumFractionDigits: 2 })
  return (
    <section className="today-card" aria-labelledby="today-money">
      <div className="today-card-head"><h2 id="today-money">{bn ? 'আজকের খরচ' : 'Spending today'}</h2><Link className="today-link" href="/money/?action=expense" prefetch={false}>{bn ? '+ খরচ' : '+ Expense'}</Link></div>
      {!count && <p className="today-empty">{bn ? 'আজ কোনো খরচ লেখা হয়নি।' : 'No expenses recorded today.'}</p>}
      {!!daily.length && <ul className="today-amounts">{daily.map(({ code, amount: n }) => <li key={code}>{amount(n, code)}</li>)}</ul>}
      {!!unassigned && <p className="today-empty">{bn ? `${unassigned.toLocaleString(locale)}টি খরচের মুদ্রা জানা নেই; মোটের বাইরে রাখা হয়েছে।` : `Expenses without a known wallet currency: ${unassigned}. Not added to a total.`}</p>}
      <div className="today-budget">
        <h3>{bn ? 'এ মাসের বিভাগভিত্তিক বাজেট' : 'Category budgets this month'}</h3>
        {!budget ? <p>{bn ? 'এ মাসে কোনো বিভাগের বাজেট রাখা হয়নি।' : 'No category budgets set for this month.'}</p>
          : budget.remaining === null ? <p>{bn ? 'বিভাগের বাজেটে মুদ্রা লেখা নেই। ভিন্ন বা অজানা মুদ্রার খরচ একসঙ্গে তুলনা করা হয়নি।' : 'Category budgets have no currency. Mixed or unknown wallet currencies are not compared.'}</p>
          : <p><strong>{amount(Math.abs(budget.remaining), currency)} {budget.remaining < 0 ? (bn ? 'বেশি খরচ' : 'over budget') : (bn ? 'বাকি' : 'remaining')}</strong><br />{bn ? `বিভাগগুলোর মোট সীমা ${amount(budget.limit, currency)} থেকে সেগুলোর খরচ বাদ দিয়ে।` : `From ${amount(budget.limit, currency)} in limits, less expenses in those categories.`}</p>}
        <Link className="today-link" href="/money/?tab=budget" prefetch={false}>{bn ? 'বাজেট খুলুন' : 'Open budget'} <span aria-hidden="true">→</span></Link>
      </div>
    </section>
  )
}
