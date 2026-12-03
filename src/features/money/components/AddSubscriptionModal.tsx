'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import type { Language, RecurringTemplate, Subscription, TransactionType } from '@/lib/types'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../constants'
import { parseMoneyInput, validDate } from '../ledger'
import { useMoneyStore } from '../store/moneyStore'
import { todayISO } from '../utils'
import MoneyDialog from './MoneyDialog'
import { categoryName, cycleName, scheduleError } from './UpcomingMoneyTimeline'

type Props = { language: Language; onClose: () => void }
const billCycles = ['weekly', 'monthly', 'yearly'] as const
const recurringCycles = ['daily', ...billCycles] as const

export default function AddSubscriptionModal(props: Props) {
  return <SchedulePlanDialog {...props} bill />
}

export function AddRecurringTemplateModal(props: Props) {
  return <SchedulePlanDialog {...props} bill={false} />
}

function SchedulePlanDialog({ language, onClose, bill }: Props & { bill: boolean }) {
  const bn = language === 'bn'
  const id = useId()
  const saved = useRef(false)
  const wallets = useMoneyStore(state => state.wallets)
  const selectedWalletId = useMoneyStore(state => state.selectedWalletId)
  const choices = wallets.filter(wallet => /^[A-Z]{3}$/.test(wallet.currency))
  const [walletId, setWalletId] = useState(() => choices.find(wallet => wallet.id === selectedWalletId)?.id ?? (choices.length === 1 ? choices[0].id : ''))
  const wallet = choices.find(candidate => candidate.id === walletId)
  const [type, setType] = useState<TransactionType>('expense')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO)
  const [cycle, setCycle] = useState<RecurringTemplate['interval']>('monthly')
  const [category, setCategory] = useState(bill ? 'utilities' : 'other')
  const [note, setNote] = useState('')
  const [error, setError] = useState<{ message: string; field?: 'name' | 'wallet' | 'amount' | 'date' }>()
  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  const cadence = bill ? billCycles : recurringCycles

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saved.current) return
    const form = event.currentTarget
    const invalid = (field: NonNullable<typeof error>['field'], message: string) => {
      setError({ field, message })
      form.querySelector<HTMLElement>(`[name="${field}"]`)?.focus()
    }
    const store = useMoneyStore.getState()
    const liveWallet = store.wallets.find(candidate => candidate.id === walletId)
    const parsed = parseMoneyInput(amount)
    if (bill && !name.trim()) return invalid('name', bn ? 'বিলের নাম লিখুন।' : 'Enter the bill name.')
    if (!wallet || liveWallet?.currency !== wallet.currency || liveWallet.name !== wallet.name) {
      return invalid('wallet', bn ? 'একটি বৈধ ওয়ালেট বাছুন।' : 'Choose a valid wallet.')
    }
    if (!(parsed > 0)) return invalid('amount', bn ? 'শূন্যের চেয়ে বেশি পরিমাণ লিখুন (দশমিকের পরে সর্বোচ্চ দুই ঘর)।' : 'Enter a positive amount with at most two decimal places.')
    if (!validDate(date)) return invalid('date', bn ? 'সঠিক নির্ধারিত তারিখ দিন।' : 'Enter a valid due date.')

    const common = { amount: parsed, walletId: wallet.id, note: note.trim() || undefined, status: 'active' as const }
    let reason: string | null
    if (bill) {
      const expenseCategory = EXPENSE_CATEGORIES.find(option => option === category)
      const billingCycle: Subscription['billingCycle'] | undefined = billCycles.find(option => option === cycle)
      if (!expenseCategory || !billingCycle) return setError({ message: bn ? 'সঠিক বিভাগ ও সময়চক্র বাছুন।' : 'Choose a valid category and frequency.' })
      reason = store.addSubscription({ ...common, name: name.trim(), category: expenseCategory, billingCycle, nextBillingDate: date })
    } else {
      const selectedCategory = categories.find(option => option === category)
      if (!selectedCategory) return setError({ message: bn ? 'সঠিক বিভাগ বাছুন।' : 'Choose a valid category.' })
      reason = store.addRecurringTemplate({ ...common, type, category: selectedCategory, interval: cycle, nextDate: date })
    }
    if (reason) return setError({ message: scheduleError(reason, language) })
    saved.current = true
    onClose()
  }

  const errorId = `${id}-error`
  return <MoneyDialog title={bill ? (bn ? 'বিল যোগ করুন' : 'Add bill') : (bn ? 'নিয়মিত পরিকল্পনা যোগ করুন' : 'Add recurring plan')}
    subtitle={bn ? 'এটি একটি পরিকল্পনা। এখন কোনো লেনদেন রেকর্ড হবে না।' : 'This creates a plan, not a recorded transaction.'}
    onDismiss={onClose} initialFocus="[data-plan-initial]" footer={<>
      {error && <p id={errorId} role="alert" className="max-h-24 basis-full overflow-auto rounded-[var(--mon-radius-md)] border border-[var(--mon-expense-glow)] bg-[var(--mon-expense-bg)] p-2 text-sm text-[var(--mon-text-1)]">{error.message}</p>}
      <button type="button" className="mon-dialog-neutral" onClick={onClose}>{bn ? 'বাতিল' : 'Cancel'}</button>
      <button type="submit" form={id} className="mon-dialog-primary">{bill ? (bn ? 'বিল সংরক্ষণ করুন' : 'Save bill') : (bn ? 'পরিকল্পনা সংরক্ষণ করুন' : 'Save plan')}</button>
    </>}>
    <form id={id} noValidate onSubmit={submit} onChange={() => { if (error) setError(undefined) }} className="grid gap-3">
      {bill ? <label className="mon-dialog-field">
        <span>{bn ? 'বিলের নাম' : 'Bill name'}</span>
        <input name="name" required aria-invalid={error?.field === 'name' || undefined} aria-describedby={error?.field === 'name' ? errorId : undefined}
          data-plan-initial value={name} onChange={event => setName(event.target.value)} placeholder={bn ? 'ইন্টারনেট, ভাড়া' : 'Internet, rent'} />
      </label> : <label className="mon-dialog-field">
        <span>{bn ? 'লেনদেনের ধরন' : 'Transaction type'}</span>
        <select data-plan-initial value={type} onChange={event => {
          const next = event.target.value === 'income' ? 'income' : 'expense'
          setType(next)
          setCategory(next === 'income' ? 'salary' : 'other')
        }}>
          <option value="expense">{bn ? 'ব্যয়' : 'Expense'}</option>
          <option value="income">{bn ? 'আয়' : 'Income'}</option>
        </select>
      </label>}
      <label className="mon-dialog-field">
        <span>{bn ? 'ওয়ালেট' : 'Wallet'}</span>
        <select name="wallet" required value={wallet?.id ?? ''} onChange={event => setWalletId(event.target.value)}
          aria-invalid={error?.field === 'wallet' || undefined} aria-describedby={error?.field === 'wallet' ? errorId : undefined}>
          <option value="">{bn ? 'ওয়ালেট বাছুন' : 'Choose a wallet'}</option>
          {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.name} ({choice.currency})</option>)}
        </select>
        {choices.length === 0 && <span>{bn ? 'প্রথমে ওয়ালেট টুলসে একটি ওয়ালেট যোগ করুন।' : 'Add a wallet in Wallet Tools first.'}</span>}
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="mon-dialog-field">
          <span>{bn ? 'পরিমাণ' : 'Amount'}{wallet && ` (${wallet.currency})`}</span>
          <input name="amount" required type="text" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00"
            aria-invalid={error?.field === 'amount' || undefined} aria-describedby={error?.field === 'amount' ? errorId : undefined} />
        </label>
        <label className="mon-dialog-field">
          <span>{bn ? 'প্রথম নির্ধারিত তারিখ' : 'First due date'}</span>
          <input name="date" required type="date" value={date} onChange={event => setDate(event.target.value)}
            aria-invalid={error?.field === 'date' || undefined} aria-describedby={error?.field === 'date' ? errorId : undefined} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="mon-dialog-field">
          <span>{bn ? 'কত ঘন ঘন' : 'Frequency'}</span>
          <select value={cycle} onChange={event => { const next = cadence.find(option => option === event.target.value); if (next) setCycle(next) }}>
            {cadence.map(option => <option key={option} value={option}>{cycleName(option, language)}</option>)}
          </select>
        </label>
        <label className="mon-dialog-field">
          <span>{bn ? 'বিভাগ' : 'Category'}</span>
          <select value={category} onChange={event => setCategory(event.target.value)}>
            {categories.map(option => <option key={option} value={option}>{categoryName(option, language)}</option>)}
          </select>
        </label>
      </div>
      <label className="mon-dialog-field">
        <span>{bn ? 'নোট (ঐচ্ছিক)' : 'Note (optional)'}</span>
        <input value={note} onChange={event => setNote(event.target.value)} />
      </label>
    </form>
  </MoneyDialog>
}
