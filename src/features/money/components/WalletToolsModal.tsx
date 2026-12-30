'use client'

import { useId, useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import type { Wallet } from '@/lib/types'
import { WALLET_TYPES } from '../constants'
import { cents, parseMoneyInput, type MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import { formatCurrency } from '../utils'
import MoneyDialog from './MoneyDialog'

interface Props {
  wallets: Wallet[]
  selectedWalletId: string | null
  bn: boolean
  onClose: () => void
  onTransfer: (fromWalletId: string, toWalletId: string, amount: number) => MoneyResult
  onReconcile: (walletId: string, balance: number, note?: string) => MoneyResult
  onAddWallet: (wallet: Omit<Wallet, 'id'>) => MoneyResult
  onDeleteWallet: (walletId: string) => MoneyResult
  newWalletCurrency: string
}

type Mode = 'balance' | 'transfer' | 'wallets'
const typeNames: Record<Wallet['type'], string> = { cash: 'নগদ', bank: 'ব্যাংক', mobile: 'মোবাইল ব্যাংকিং', savings: 'সঞ্চয়' }
const colors: Record<Wallet['type'], string> = { cash: '#10b981', bank: '#3b82f6', mobile: '#c9a84c', savings: '#8b5cf6' }

export default function WalletToolsModal({ wallets, selectedWalletId, bn, onClose, onTransfer, onReconcile, onAddWallet, onDeleteWallet, newWalletCurrency }: Props) {
  const form = useId()
  const t = (en: string, bangla: string) => bn ? bangla : en
  const [mode, setMode] = useState<Mode>('balance')
  const [walletId, setWalletId] = useState(selectedWalletId || wallets[0]?.id || '')
  const [target, setTarget] = useState('')
  const [input, setInput] = useState('')
  const [note, setNote] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<Wallet['type']>('mobile')
  const [removing, setRemoving] = useState<Wallet | null>(null)
  const [error, setError] = useState('')

  const wallet = wallets.find(item => item.id === walletId) ?? wallets[0]
  const targets = wallets.filter(item => item.id !== wallet?.id && item.currency === wallet?.currency)
  const to = targets.find(item => item.id === target) ?? targets[0]
  const money = (item: Wallet, value = item.balance) => formatCurrency(value, `${item.currency} `, bn)
  const amount = parseMoneyInput(input), units = cents(amount)
  const change = (value: string) => { setInput(value); setError('') }
  const choose = (next: Mode) => { setMode(next); setInput(''); setNote(''); setError('') }
  const settle = (reason: MoneyResult, done: () => void) => { if (reason) setError(moneyReason(reason, bn)); else done() }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mode === 'balance') {
      if (wallet) settle(onReconcile(wallet.id, amount, note.trim() || undefined), onClose)
    } else if (mode === 'transfer') {
      if (wallet && to) settle(onTransfer(wallet.id, to.id, amount), onClose)
    } else {
      settle(onAddWallet({ name: name.trim(), type, balance: input.trim() ? amount : 0, currency: newWalletCurrency, color: colors[type],
        icon: WALLET_TYPES.find(item => item.type === type)?.icon ?? '💳', isDefault: wallets.length === 0 }), () => { setName(''); change('') })
    }
  }

  if (removing) return <MoneyDialog key="remove" kind="alert" title={t('Remove this wallet?', 'এই ওয়ালেট সরাবেন?')} onDismiss={() => { setRemoving(null); setError('') }} initialFocus="[data-money-safe]" footer={<>
    <button type="button" className="mon-dialog-neutral" data-money-safe onClick={() => { setRemoving(null); setError('') }}>{t('Keep wallet', 'রেখে দিন')}</button>
    <button type="button" className="mon-dialog-danger" disabled={wallets.length <= 1} onClick={() => settle(onDeleteWallet(removing.id), () => setRemoving(null))}>{t('Remove wallet', 'ওয়ালেট সরান')}</button>
  </>}>
    <p className="font-semibold" dir="auto">{removing.name} · {money(removing)}</p>
    <p className="mon-entry-hint mt-2">{wallets.length > 1
      ? t('Only an empty wallet with no entries, loans, bills or goals can be removed.', 'শুধু খালি ওয়ালেট সরানো যায়, যার সঙ্গে কোনো লেনদেন, ঋণ, বিল বা সঞ্চয় নেই।')
      : t('At least one wallet has to stay.', 'অন্তত একটি ওয়ালেট রাখতে হবে।')}</p>
    {error && <p role="alert" className="mon-entry-error mt-2">{error}</p>}
  </MoneyDialog>

  const difference = wallet ? (units - cents(wallet.balance)) / 100 : NaN
  const picker = (label: string) => <label className="mon-dialog-field">{label}
    <select value={wallet?.id ?? ''} onChange={e => { setWalletId(e.target.value); setError('') }}>
      {wallets.map(item => <option key={item.id} value={item.id}>{item.name} · {money(item)}</option>)}
    </select></label>

  return <MoneyDialog key="tools" title={t('Wallet tools', 'ওয়ালেট টুলস')} onDismiss={onClose} footer={<>
    <button type="button" className="mon-dialog-neutral" onClick={onClose}>{t('Close', 'বন্ধ করুন')}</button>
    <button type="submit" form={form} className="mon-dialog-primary" disabled={mode === 'transfer' && !to}>
      {mode === 'balance' ? t('Correct balance', 'ব্যালান্স ঠিক করুন') : mode === 'transfer' ? t('Record transfer', 'স্থানান্তর লিখুন') : t('Add wallet', 'ওয়ালেট যোগ করুন')}</button>
  </>}>
    <form id={form} className="mon-entry-form" onSubmit={submit} noValidate>
      <div role="group" aria-label={t('Wallet tool', 'টুল')} className="mon-entry-type mon-entry-type-3">
        {([['balance', t('Fix balance', 'ব্যালান্স ঠিক')], ['transfer', t('Transfer', 'স্থানান্তর')], ['wallets', t('Wallets', 'ওয়ালেট')]] as const).map(([id, label]) =>
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => choose(id)}>{label}</button>)}
      </div>

      {mode === 'balance' && wallet && <>
        <p className="mon-entry-hint">{t('Count the money or check your bank app, then enter what is really there now.', 'টাকা গুনে বা ব্যাংকের অ্যাপ দেখে এখন আসলে কত আছে তা লিখুন।')}</p>
        {picker(t('Wallet', 'ওয়ালেট'))}
        <label className="mon-dialog-field">{t('Actual balance now', 'এখন আসলে আছে')} ({wallet.currency})<input inputMode="decimal" value={input} onChange={e => change(e.target.value)} /></label>
        {units >= 0 && difference !== 0 && <p className="mon-entry-hint" role="status">{difference > 0
          ? t(`${money(wallet, difference)} will be added as a correction.`, `সংশোধন হিসেবে ${money(wallet, difference)} যোগ হবে।`)
          : t(`${money(wallet, -difference)} will be removed as a correction.`, `সংশোধন হিসেবে ${money(wallet, -difference)} কমবে।`)}{' '}
          {t('A correction is not counted as income or spending.', 'সংশোধন আয় বা খরচ হিসেবে ধরা হয় না।')}</p>}
        <label className="mon-dialog-field">{t('Note (optional)', 'নোট (ঐচ্ছিক)')}<input value={note} onChange={e => setNote(e.target.value)} /></label>
      </>}

      {mode === 'transfer' && wallet && <>
        {picker(t('From', 'যেখান থেকে'))}
        {to ? <>
          <label className="mon-dialog-field">{t('To', 'যেখানে')}<select value={to.id} onChange={e => setTarget(e.target.value)}>
            {targets.map(item => <option key={item.id} value={item.id}>{item.name} · {money(item)}</option>)}</select></label>
          <label className="mon-dialog-field">{t('Amount', 'অঙ্ক')} ({wallet.currency})<input inputMode="decimal" value={input} onChange={e => change(e.target.value)} /></label>
          {units > 0 && units <= cents(wallet.balance) && <p className="mon-entry-hint" role="status">{t('After the transfer', 'স্থানান্তরের পর')}: {wallet.name} {money(wallet, (cents(wallet.balance) - units) / 100)} · {to.name} {money(to, (cents(to.balance) + units) / 100)}</p>}
          <p className="mon-entry-hint">{t('This records a move you already made. It does not send money.', 'আপনি যে টাকা সরিয়েছেন শুধু তা লেখা হবে। অ্যাপ কোনো টাকা পাঠায় না।')}</p>
        </> : <p className="mon-entry-hint">{t(`Add another ${wallet.currency} wallet first. Currencies are not converted.`, `আগে ${wallet.currency} মুদ্রার আরেকটি ওয়ালেট যোগ করুন। মুদ্রা রূপান্তর করা হয় না।`)}</p>}
      </>}

      {mode === 'wallets' && <>
        <ul className="mon-studio-removal">{wallets.map(item => <li key={item.id}>
          <div><strong dir="auto">{item.name}</strong><span>{money(item)}</span></div>
          <button type="button" className="mon-dialog-neutral" aria-label={`${t('Remove wallet', 'ওয়ালেট সরান')}: ${item.name}`} onClick={() => { setRemoving(item); setError('') }}><Trash2 size={16} aria-hidden="true" /></button>
        </li>)}</ul>
        <div className="mon-entry-fields">
          <label className="mon-dialog-field">{t('New wallet name', 'নতুন ওয়ালেটের নাম')}<input maxLength={60} value={name} onChange={e => { setName(e.target.value); setError('') }} /></label>
          <label className="mon-dialog-field">{t('Type', 'ধরন')}<select value={type} onChange={e => setType(e.target.value as Wallet['type'])}>
            {WALLET_TYPES.map(item => <option key={item.type} value={item.type}>{bn ? typeNames[item.type] : item.label}</option>)}</select></label>
        </div>
        <label className="mon-dialog-field">{t('Money in it now', 'এখন যত টাকা আছে')} ({newWalletCurrency})<input inputMode="decimal" value={input} onChange={e => change(e.target.value)} /></label>
      </>}
      {error && <p role="alert" className="mon-entry-error">{error}</p>}
    </form>
  </MoneyDialog>
}
