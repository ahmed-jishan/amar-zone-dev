'use client'

import { useId, useState, type FormEvent } from 'react'
import type { SavingsGoal, Transaction, Wallet } from '@/lib/types'
import { cents, parseMoneyInput, validDate, type MoneyResult } from '../ledger'
import { moneyReason } from '../messages'
import { goalSupportsWallet } from '../savings'
import { bookAmount } from './MoneyStudio'
import MoneyDialog from './MoneyDialog'

type AddGoalProps = { onClose: () => void; onAdd: (input: Omit<SavingsGoal, 'id' | 'createdAt'>) => MoneyResult; wallets: readonly Wallet[]; selectedWalletId?: string; bn: boolean }

export function AddGoalModal({ onClose, onAdd, wallets, selectedWalletId, bn }: AddGoalProps) {
  const form = useId()
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [opening, setOpening] = useState('')
  const [date, setDate] = useState('')
  const [walletId, setWalletId] = useState(selectedWalletId || '')
  const [discard, setDiscard] = useState(false)
  const [error, setError] = useState('')
  const wallet = wallets.find(item => item.id === walletId)
  const dismiss = () => discard ? setDiscard(false) : name || target || opening || date || walletId !== (selectedWalletId || '') ? setDiscard(true) : onClose()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const targetAmount = parseMoneyInput(target), currentAmount = opening.trim() ? parseMoneyInput(opening) : 0
    if (!name.trim() || !wallet || !(cents(targetAmount) > 0) || !(cents(currentAmount) >= 0) || cents(currentAmount) > cents(targetAmount) || (date && !validDate(date))) {
      setError(bn ? 'নাম, ওয়ালেট, সঠিক লক্ষ্য ও শুরুর অঙ্ক দিন।' : 'Enter a name, a wallet, a valid target and opening amount.'); return
    }
    const reason = onAdd({ title: name.trim(), targetAmount, currentAmount, deadline: date || undefined, walletId: wallet.id })
    if (reason) setError(moneyReason(reason, bn))
    else onClose()
  }
  return <MoneyDialog title={discard ? (bn ? 'খসড়া বাদ দেবেন?' : 'Discard savings draft?') : (bn ? 'সঞ্চয়ের লক্ষ্য যোগ করুন' : 'Add savings goal')}
    onDismiss={dismiss} kind={discard ? 'alert' : 'sheet'} initialFocus={discard ? '[data-money-safe]' : '[data-goal-name]'} footer={discard ? <>
      <button type="button" className="mon-dialog-neutral" data-money-safe onClick={() => setDiscard(false)}>{bn ? 'লেখা চালিয়ে যান' : 'Keep editing'}</button>
      <button type="button" className="mon-dialog-danger" onClick={onClose}>{bn ? 'খসড়া বাদ দিন' : 'Discard draft'}</button>
    </> : <><button type="button" className="mon-dialog-neutral" onClick={dismiss}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="submit" className="mon-dialog-primary" form={form}>{bn ? 'সেভ করুন' : 'Save goal'}</button></>}>
    {discard ? <p>{bn ? 'সেভ না করা তথ্য রাখা হবে না।' : 'Unsaved fields will be lost.'}</p> : <form id={form} onSubmit={submit} className="space-y-3" noValidate>
      <label className="mon-dialog-field">{bn ? 'লক্ষ্যের নাম' : 'Goal name'}<input data-goal-name maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="mon-dialog-field">{bn ? 'মুদ্রা নির্ধারণের ওয়ালেট' : 'Wallet for this goal’s currency'}<select value={walletId} onChange={e => setWalletId(e.target.value)}>
        <option value="">{bn ? 'একটি ওয়ালেট বাছুন' : 'Choose a wallet'}</option>{wallets.map(item => <option key={item.id} value={item.id}>{item.name} · {item.currency}</option>)}
      </select></label>
      <label className="mon-dialog-field">{bn ? 'লক্ষ্য' : 'Target amount'}{wallet && ` (${wallet.currency})`}<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} /></label>
      <label className="mon-dialog-field">{bn ? 'আগে থেকেই সঞ্চয় করা আছে (ঐচ্ছিক)' : 'Already saved (optional)'}{wallet && ` (${wallet.currency})`}<input inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} /></label>
      <p className="mon-studio-card-note">{bn ? 'আগের সঞ্চয় এখানে লিখলে ওয়ালেট থেকে টাকা কাটা হবে না। ওয়ালেটে থাকা একই টাকা আবার লিখবেন না।' : 'Opening savings are tracked separately; this does not debit a wallet. Do not enter money already counted in its balance.'}</p>
      <label className="mon-dialog-field">{bn ? 'শেষ তারিখ (ঐচ্ছিক)' : 'Deadline (optional)'}<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      {error && <p role="alert" className="text-[var(--mon-expense)]">{error}</p>}
    </form>}
  </MoneyDialog>
}

type Props = {
  goals: SavingsGoal[]; wallets: Wallet[]; rows: Transaction[]; bn: boolean; onAdd: () => void;
  onBind: (id: string, walletId: string) => MoneyResult; onContribute: (id: string, amount: number, walletId: string) => MoneyResult;
  onWithdraw: (id: string, amount: number, walletId: string) => MoneyResult; onDelete: (id: string) => MoneyResult; onCreateTask: (title: string, due?: string) => void;
}

export default function SavingsGoals({ goals, wallets, rows, bn, onAdd, onBind, onContribute, onWithdraw, onDelete, onCreateTask }: Props) {
  const [review, setReview] = useState<{ kind: 'bind' | 'contribute' | 'withdraw' | 'delete'; goal: SavingsGoal } | null>(null)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const form = useId()
  const locale = bn ? 'bn-BD' : 'en-BD'
  const close = () => { setReview(null); setInput(''); setError('') }
  const walletFor = (goal: SavingsGoal) => wallets.find(wallet => wallet.id === goal.walletId && goalSupportsWallet(goal, wallet, wallets, rows))
  const currentWallet = review && walletFor(review.goal)
  const amount = parseMoneyInput(input)
  const accessibleWallets = review ? wallets.filter(wallet => goalSupportsWallet(review.goal, wallet, wallets, rows)) : []

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review || goals.find(goal => goal.id === review.goal.id) !== review.goal) {
      setError(bn ? 'লক্ষ্যটি বদলেছে। আবার খুলুন।' : 'The goal changed. Open it again.'); return
    }
    let reason: MoneyResult
    if (review.kind === 'delete') reason = onDelete(review.goal.id)
    else if (review.kind === 'bind') reason = onBind(review.goal.id, input)
    else if (!currentWallet || !(cents(amount) > 0)) reason = bn ? 'ধনাত্মক অঙ্ক দিন।' : 'Enter a positive amount with up to two decimal places.'
    else reason = (review.kind === 'withdraw' ? onWithdraw : onContribute)(review.goal.id, amount, currentWallet.id)
    if (reason) setError(moneyReason(reason, bn))
    else close()
  }

  return <section className="space-y-3" aria-labelledby="mon-savings">
    <div className="mon-studio-card-head"><h2 className="mon-studio-card-title" id="mon-savings">{bn ? 'সঞ্চয়ের লক্ষ্য' : 'Savings goals'}</h2>
      <button type="button" className="mon-studio-primary" onClick={onAdd}>{bn ? 'লক্ষ্য যোগ করুন' : 'Add goal'}</button></div>
    {!goals.length && <p className="mon-studio-card mon-studio-card-note">{bn ? 'এখনও কোনো লক্ষ্য নেই।' : 'No savings goals yet.'}</p>}
    {goals.map(goal => {
      const wallet = walletFor(goal)
      const funded = goal.currentAmount !== 0
      const saved = cents(goal.currentAmount), target = cents(goal.targetAmount)
      const progress = wallet && target > 0 && saved >= 0 ? saved >= target ? 100 : Math.min(99, Math.floor(saved / target * 100)) : null
      return <article key={goal.id} className="mon-studio-card space-y-2">
        <h3 className="mon-studio-card-title" dir="auto">{goal.title}</h3>
        {wallet ? <p className="mon-studio-card-note">{bookAmount(goal.currentAmount, wallet.currency, bn)} / {bookAmount(goal.targetAmount, wallet.currency, bn)} · {wallet.name}</p>
          : <p className="mon-studio-card-note">{bn ? 'মুদ্রা যাচাই করা নেই। আগে সঠিক ওয়ালেট যুক্ত করুন।' : 'Currency is not verified. Link the correct wallet first.'} {bn ? 'সংরক্ষিত অঙ্ক:' : 'Stored amount:'} {bookAmount(goal.currentAmount, '', bn).trim()} / {bookAmount(goal.targetAmount, '', bn).trim()}</p>}
        {progress != null && <p className="mon-studio-card-note">{progress.toLocaleString(locale)}% {bn ? 'সঞ্চিত' : 'saved'}</p>}
        {goal.deadline && <time className="mon-studio-card-note" dateTime={goal.deadline}>{goal.deadline}</time>}
        <div className="flex flex-wrap gap-2">
          {!wallet ? <button type="button" className="mon-studio-action" onClick={() => setReview({ kind: 'bind', goal })}>{bn ? 'ওয়ালেট যুক্ত করুন' : 'Link a wallet'}</button>
            : progress != null && progress < 100 && <button type="button" className="mon-studio-primary" onClick={() => setReview({ kind: 'contribute', goal })}>{bn ? 'সঞ্চয় যোগ করুন' : 'Add savings'}</button>}
          {wallet && goal.currentAmount > 0 && <button type="button" className="mon-studio-action" onClick={() => setReview({ kind: 'withdraw', goal })}>{bn ? 'ফেরত নিন' : 'Take back'}</button>}
          <button type="button" className="mon-studio-action" onClick={() => onCreateTask(goal.title, goal.deadline)}>{bn ? 'কাজ তৈরি করুন' : 'Create task'}</button>
          {!funded && <button type="button" className="mon-studio-action" onClick={() => setReview({ kind: 'delete', goal })}>{bn ? 'খালি লক্ষ্য সরান' : 'Remove empty goal'}</button>}
        </div>
      </article>
    })}
    {review && <MoneyDialog onDismiss={close} kind={review.kind === 'delete' ? 'alert' : 'sheet'}
      title={review.kind === 'delete' ? (bn ? 'খালি লক্ষ্য সরাবেন?' : 'Remove empty goal?') : review.kind === 'bind' ? (bn ? 'সঠিক ওয়ালেট যুক্ত করুন' : 'Link a savings wallet') : review.kind === 'withdraw' ? (bn ? 'সঞ্চয় ফেরত নিন' : 'Take savings back') : (bn ? 'সঞ্চয় রেকর্ড করুন' : 'Record a contribution')}
      initialFocus={review.kind === 'delete' ? '[data-money-safe]' : '[data-goal-value]'} footer={<>
        <button type="button" className="mon-dialog-neutral" data-money-safe onClick={close}>{bn ? 'বাতিল' : 'Cancel'}</button>
        <button type="submit" form={form} className={review.kind === 'delete' ? 'mon-dialog-danger' : 'mon-dialog-primary'} disabled={review.kind === 'bind' && !input}>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</button>
      </>}>
      <form id={form} onSubmit={save} className="space-y-3"><p className="font-semibold" dir="auto">{review.goal.title}</p>
        {review.kind === 'bind' && <>
          <p className="mon-studio-card-note">{bn ? 'ঠিক মুদ্রার ওয়ালেট বাছুন। এতে ব্যালান্স বদলাবে না।' : 'Choose the original currency. Linking a wallet does not change any balance.'}</p>
          {accessibleWallets.length ? <label className="mon-dialog-field">{bn ? 'ওয়ালেট' : 'Wallet'}<select data-goal-value value={input} onChange={e => setInput(e.target.value)}>
            <option value="">{bn ? 'বাছুন' : 'Choose'}</option>{accessibleWallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name} · {wallet.currency}</option>)}
          </select></label> : <p className="mon-studio-card-note">{bn ? 'আগের এন্ট্রির সঙ্গে কোনো ওয়ালেট মেলেনি। ব্যালান্স না বদলে লক্ষ্যটি রাখা হয়েছে।' : 'No wallet matches every linked entry. The goal is retained without changing balances.'}</p>}
        </>}
        {(review.kind === 'contribute' || review.kind === 'withdraw') && currentWallet && <>
          <p className="mon-studio-card-note">{review.kind === 'withdraw' ? (bn ? `লক্ষ্যে জমা আছে ${bookAmount(review.goal.currentAmount, currentWallet.currency, bn)}। যা ফেরত নেবেন তা ${currentWallet.name} ওয়ালেটে যোগ হবে, আয় হিসেবে ধরা হবে না।` : `This goal has ${bookAmount(review.goal.currentAmount, currentWallet.currency, bn)}. What you take back is added to ${currentWallet.name} and is not counted as income.`) : bn ? `রেকর্ড করা টাকা ${currentWallet.name} থেকে সঞ্চয়ে যাবে। ব্যাংকে টাকা পাঠানো হবে না।` : `This moves recorded funds from ${currentWallet.name} to savings. It does not send a bank payment.`}</p>
          <label className="mon-dialog-field">{bn ? 'অঙ্ক' : 'Amount'} ({currentWallet.currency})<input data-goal-value inputMode="decimal" value={input} onChange={e => setInput(e.target.value)} /></label>
        </>}
        {error && <p role="alert" className="text-[var(--mon-expense)]">{error}</p>}
      </form>
    </MoneyDialog>}
  </section>
}
