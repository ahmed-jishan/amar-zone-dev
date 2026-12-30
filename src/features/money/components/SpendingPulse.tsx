'use client'

import { useState } from 'react'
import type { Wallet } from '@/lib/types'
import { useMoneyStore } from '../store/moneyStore'
import { selectDailyAllowance, selectDailySpending } from '../selectors'
import { scheduledOutgoing } from '../recurring'
import { cents, parseMoneyInput } from '../ledger'
import { formatCurrency, todayISO } from '../utils'

export default function SpendingPulse({ bn = false }: { bn?: boolean; currencySymbol?: string }) {
  const { transactions, wallets, selectedWalletId } = useMoneyStore()
  const wallet = wallets.find(w => w.id === selectedWalletId) ?? wallets.find(w => w.isDefault) ?? wallets[0]
  if (!wallet) return null
  const spent = selectDailySpending(transactions.filter(t => t.walletId === wallet.id), todayISO())
  return (
    <section className="mon-card space-y-3 p-4">
      <div><h3 className="text-sm font-bold">{bn ? `আজ ${wallet.name} থেকে খরচ` : `Spent today from ${wallet.name}`}</h3>
        <p className="text-xl font-bold">{formatCurrency(spent, `${wallet.currency} `, bn)}</p>
        <p className="mon-studio-card-note">{bn ? 'অন্য ওয়ালেট দেখতে উপরে ওয়ালেট বদলান।' : 'Change the wallet at the top to see another one.'}</p>
      </div>
      <details className="border-t border-[var(--mon-border)] pt-3">
        <summary className="mon-studio-disclosure text-sm font-semibold text-[var(--mon-gold)]">{bn ? 'দিনে কত খরচ করা যাবে' : 'How much can I spend a day?'}</summary>
        <AllowanceInputs key={wallet.id} wallet={wallet} bn={bn} />
      </details>
    </section>
  )
}

function AllowanceInputs({ wallet, bn }: { wallet: Wallet; bn: boolean }) {
  const { transactions, wallets, subscriptions, recurringTemplates } = useMoneyStore()
  const [days, setDays] = useState(''), [bills, setBills] = useState(''), [reserve, setReserve] = useState('')
  const dayCount = parseMoneyInput(days)
  const known = Number.isSafeInteger(dayCount) && dayCount > 0 && dayCount <= 366
    ? scheduledOutgoing({ transactions, wallets, subscriptions, recurringTemplates }, wallet.id, todayISO(), dayCount) : 0
  // Until the person types an amount, use the bills already planned for this wallet.
  const billAmount = bills.trim() ? parseMoneyInput(bills) : known
  const reserveAmount = reserve.trim() ? parseMoneyInput(reserve) : 0
  const estimate = selectDailyAllowance(wallet, dayCount, reserveAmount, billAmount)
  const money = (n: number) => formatCurrency(n, `${wallet.currency} `, bn)
  const field = (label: string, value: string, change: (value: string) => void, mode: 'numeric' | 'decimal', placeholder?: string) => <label className="text-sm">{label}
    <input inputMode={mode} value={value} placeholder={placeholder} onChange={e => change(e.target.value)} className="mon-studio-input mt-1 w-full" /></label>
  return <div className="mt-3 space-y-3 text-sm">
    <p>{bn ? `শুধু ${wallet.name}-এ রেকর্ড করা ${money(wallet.balance)} ধরে হিসাব। অন্য ওয়ালেট বা ভবিষ্যতের আয় ধরা হয়নি।` : `Uses only the recorded ${money(wallet.balance)} in ${wallet.name}. Other wallets and future income are not counted.`}</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {field(bn ? 'কত দিন (আজসহ)' : 'Days (including today)', days, setDays, 'numeric')}
      {field(`${bn ? 'বিল বাবদ' : 'Bills to pay'} (${wallet.currency})`, bills, setBills, 'decimal', known ? String(known) : '0')}
      {field(`${bn ? 'হাতে রাখব' : 'Keep aside'} (${wallet.currency})`, reserve, setReserve, 'decimal', '0')}
    </div>
    {known > 0 && <p className="mon-studio-card-note">{bn ? `এই ওয়ালেটের নির্ধারিত ও বকেয়া বিল: ${money(known)}।` : `Planned and overdue bills for this wallet: ${money(known)}.`}
      {bills.trim() && cents(billAmount) !== cents(known) ? (bn ? ' আপনার লেখা অঙ্কটি ব্যবহার হচ্ছে।' : ' Your own amount is used instead.') : ''}</p>}
    <output aria-live="polite" className="block">
      {estimate ? <><strong className="text-lg">{money(estimate.daily)} {bn ? '/ দিন' : '/ day'}</strong>
        <span className="block">({money(wallet.balance)} − {money(billAmount)} − {money(reserveAmount)}) ÷ {dayCount.toLocaleString(bn ? 'bn-BD' : 'en-US')}</span>
        {estimate.shortfall > 0 && <span className="block text-[var(--mon-expense)]">{bn ? 'টাকা কম পড়বে' : 'Short by'}: {money(estimate.shortfall)}</span>}
      </> : days.trim() ? (bn ? 'দিনের সংখ্যা ও অঙ্কগুলো ঠিকভাবে দিন।' : 'Check the number of days and the amounts.') : (bn ? 'কত দিন চালাতে হবে তা লিখুন।' : 'Enter how many days the money has to last.')}
    </output>
  </div>
}
