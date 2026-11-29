'use client'

import { useState } from 'react'
import type { Wallet } from '@/lib/types'
import { useMoneyStore } from '../store/moneyStore'
import { selectDailyAllowance, selectDailySpending } from '../selectors'
import { parseMoneyInput } from '../ledger'
import { formatCurrency, todayISO } from '../utils'

export default function SpendingPulse({ currencySymbol }: { currencySymbol: string }) {
  const { transactions, wallets, selectedWalletId, setSelectedWallet } = useMoneyStore()
  const wallet = wallets.find(w => w.id === selectedWalletId) ?? wallets.find(w => w.isDefault) ?? wallets[0]
  if (!wallet) return <p className="mon-card p-4">Choose a wallet to plan spending.</p>
  const spent = selectDailySpending(transactions.filter(t => t.walletId === wallet.id), todayISO())
  return (
    <section className="mon-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-xs font-bold uppercase tracking-wide">Spent today</h3>
          <p className="text-xl font-bold">{formatCurrency(spent, wallet.currency ? `${wallet.currency} ` : currencySymbol)}</p>
        </div>
        <label className="text-xs">Wallet
          <select value={wallet.id} onChange={e => setSelectedWallet(e.target.value)} className="ml-2 rounded-md bg-[var(--mon-surface-2)] p-2">
            {wallets.map(w => <option key={w.id} value={w.id}>{w.name} ({w.currency})</option>)}
          </select>
        </label>
      </div>
      <details className="border-t border-[var(--mon-border)] pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--mon-gold)]">Estimate a daily spending allowance</summary>
        <AllowanceInputs key={wallet.id} wallet={wallet} />
      </details>
    </section>
  )
}

function AllowanceInputs({ wallet }: { wallet: Wallet }) {
  const [days, setDays] = useState(''), [bills, setBills] = useState(''), [reserve, setReserve] = useState('')
  const estimate = selectDailyAllowance(wallet, parseMoneyInput(days), parseMoneyInput(reserve), parseMoneyInput(bills))
  const money = (n: number) => formatCurrency(n, `${wallet.currency} `)
  return <div className="mt-3 space-y-3 text-sm">
    <p>Use only the recorded {money(wallet.balance)} in {wallet.name}. Do not include credit limits, other wallets or expected income.</p>
    <p className="text-xs text-[var(--mon-text-3)]">For this estimate only. Enter unpaid bills due from this wallet during the period and the reserve to leave untouched. Enter 0 for none.</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {([['Days (including today)', days, setDays], [`Bills (${wallet.currency})`, bills, setBills], [`Reserve (${wallet.currency})`, reserve, setReserve]] as const).map(([label, value, change]) => (
        <label key={label} className="text-xs">{label}
          <input inputMode={label.startsWith('Days') ? 'numeric' : 'decimal'} value={value} onChange={e => change(e.target.value)} className="mt-1 w-full rounded-md border border-[var(--mon-border)] bg-[var(--mon-surface-2)] p-2 text-base" />
        </label>
      ))}
    </div>
    <output aria-live="polite" className="block">
      {estimate ? <><strong>{money(estimate.daily)} / day</strong>
        <span className="block text-xs">({money(wallet.balance)} - {money(parseMoneyInput(bills))} bills - {money(parseMoneyInput(reserve))} reserve) / {days} days, rounded down, minimum 0.</span>
        {estimate.shortfall > 0 && <span className="block text-[var(--mon-expense)]">Shortfall: {money(estimate.shortfall)}</span>}
      </> : 'Enter a positive whole number of days and valid amounts in this wallet currency.'}
    </output>
  </div>
}
