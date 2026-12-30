'use client'

import { ArrowDownLeft, ArrowUpRight, BookOpen, Eye, EyeOff, Wallet as WalletIcon } from 'lucide-react'
import ShellTabRow from '@/components/shared/ShellTabRow'
import type { Wallet } from '@/lib/types'
import { moneyLocale } from '../utils'
import type { MoneyTabKey } from './premium/types'

const tabs: { id: MoneyTabKey; en: string; bn: string }[] = [
  { id: 'overview', en: 'Overview', bn: 'সারাংশ' }, { id: 'transactions', en: 'Transactions', bn: 'লেনদেন' },
  { id: 'budget', en: 'Budget', bn: 'বাজেট' }, { id: 'bills', en: 'Bills', bn: 'বিল' },
  { id: 'goals', en: 'Goals', bn: 'সঞ্চয়' }, { id: 'loans', en: 'Loans', bn: 'ঋণ' }, { id: 'analytics', en: 'Analytics', bn: 'রিপোর্ট' },
]

export const moneyTabs = tabs.map(tab => tab.id)

export function bookAmount(amount: number, currency: string, bn: boolean) {
  if (!Number.isFinite(amount)) return '–'
  const number = Math.abs(amount).toLocaleString(moneyLocale(currency, bn), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${amount <= -0.005 ? '-' : ''}${currency} ${number}`
}

export function StudioControls({ bn, tab, wallets, selected, onWallet, onEntry, onTools, onTab }: {
  bn: boolean; tab: MoneyTabKey; wallets: Wallet[]; selected?: Wallet; onWallet: (id: string) => void;
  onEntry: (type: 'expense' | 'income') => void; onTools: () => void; onTab: (tab: MoneyTabKey) => void;
}) {
  return <>
    <ShellTabRow as="div" className="mon-studio-tabs" role="group" aria-label={bn ? 'টাকার বিভাগ' : 'Money sections'} revealSelection={tab}>
      {tabs.map(item => <button type="button" key={item.id} aria-pressed={item.id === tab} onClick={event => {
        if (item.id !== tab) event.currentTarget.closest('.shell-content')?.scrollTo({ top: 0 })
        onTab(item.id)
      }}>{bn ? item.bn : item.en}</button>)}
    </ShellTabRow>
    <header className="mon-studio-header">
      <div>
        <p className="mon-studio-kicker"><BookOpen size={15} aria-hidden="true" />{bn ? 'আমার খাতা' : 'Personal ledger'}</p>
        <h1 tabIndex={-1} data-money-focus>{bn ? 'টাকা' : 'Money'}</h1>
      </div>
      <label className="mon-studio-scope">{bn ? 'লেনদেনের ওয়ালেট' : 'Entry wallet'}
        <select value={selected?.id ?? ''} disabled={!wallets.length} onChange={e => onWallet(e.target.value)}>
          {!wallets.length && <option value="">{bn ? 'কোনো ওয়ালেট নেই' : 'No wallets'}</option>}
          {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}
        </select>
      </label>
    </header>
    <div className="mon-studio-console">
      <div className="mon-studio-actions" role="group" aria-label={bn ? 'দ্রুত লেনদেন' : 'Quick money actions'}>
        <button type="button" className="mon-studio-primary" aria-haspopup="dialog" onClick={() => onEntry('expense')}><ArrowUpRight size={18} aria-hidden="true" />{bn ? 'খরচ লিখুন' : 'Log expense'}</button>
        <button type="button" className="mon-studio-action" aria-haspopup="dialog" onClick={() => onEntry('income')}><ArrowDownLeft size={18} aria-hidden="true" />{bn ? 'আয় লিখুন' : 'Log income'}</button>
        <button type="button" className="mon-studio-action" aria-haspopup="dialog" onClick={onTools}><WalletIcon size={17} aria-hidden="true" />{bn ? 'ওয়ালেট টুলস' : 'Wallet tools'}</button>
      </div>
    </div>
  </>
}

export function LedgerCover({ bn, currency, walletCount, balance, income, expense, date, visible, setVisible }: {
  bn: boolean; currency: string; walletCount: number; balance: number; income: number; expense: number; date: string; visible: boolean; setVisible: (visible: boolean) => void;
}) {
  const day = new Date(`${date}T12:00:00`).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short' })
  return <section className="mon-ledger-cover" aria-labelledby="mon-ledger-cover-heading">
    <div className="mon-ledger-folio">
      <span>{currency} <span aria-hidden="true">/</span> {walletCount.toLocaleString(bn ? 'bn-BD' : 'en-GB')} {bn ? 'ওয়ালেট' : walletCount === 1 ? 'wallet' : 'wallets'}</span>
      <button type="button" className="mon-studio-eye" aria-pressed={!visible} aria-label={bn ? 'ওয়ালেটের ব্যালান্স ঢাকুন' : 'Hide wallet balance'} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
      </button>
    </div>
    <h2 id="mon-ledger-cover-heading">{bn ? 'ওয়ালেটগুলোর রেকর্ড করা ব্যালান্স' : 'Recorded wallet balance'}</h2>
    {visible ? <p className="mon-ledger-balance"><span>{currency}</span> {Number.isFinite(balance) ? `${balance < 0 ? '-' : ''}${Math.abs(balance).toLocaleString(moneyLocale(currency, bn), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '–'}</p> : <p className="mon-ledger-balance" aria-label={bn ? 'ব্যালান্স ঢাকা আছে' : 'Wallet balance hidden'}>••••••</p>}
    <div className="mon-ledger-foot">
      <p className="mon-ledger-period">{bn ? `এই মাসে ${day} পর্যন্ত` : `This month through ${day}`}</p>
      <div className="mon-ledger-flows">
        <div><span>{bn ? 'রেকর্ড করা আয়' : 'Recorded income'}</span><strong className="mon-ledger-in">{bookAmount(income, currency, bn)}</strong></div>
        <div><span>{bn ? 'রেকর্ড করা খরচ' : 'Recorded spending'}</span><strong className="mon-ledger-out">{bookAmount(expense, currency, bn)}</strong></div>
      </div>
      <p className="mon-ledger-period">{bn ? 'স্থানান্তর, ঋণ, সঞ্চয় ও ব্যালান্স সংশোধন আয় বা খরচে ধরা হয় না।' : 'Transfers, loans, savings and balance corrections are not counted as income or spending.'}</p>
    </div>
  </section>
}
