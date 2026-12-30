'use client'

import { moneyLocale } from '@/features/money/utils'
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowDownLeft, Check, Undo2 } from 'lucide-react'
import { CATEGORY_META, INCOME_CATEGORIES } from '@/features/money/constants'
import { parseMoneyInput } from '@/features/money/ledger'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { walletCode } from '@/features/money/transactionEntry'
import { todayISO } from '@/features/money/utils'
import type { Transaction } from '@/lib/types'
import { commandWallets, createIncomeReview, saveIncomeReview, undoIncomeReview, type IncomeCommand } from './commandIncome'

export default function IncomeCommandReview({ bn, command, onEdit, onNext, onDismiss, onApplied }: {
  bn: boolean; command: IncomeCommand; onEdit: () => void; onNext: () => void; onDismiss: () => void; onApplied: () => void
}) {
  const t = (en: string, bengali: string) => bn ? bengali : en
  const uid = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const submitting = useRef(false)
  const [review] = useState(() => createIncomeReview(command))
  const [draft, setDraft] = useState(review.draft)
  const [receipt, setReceipt] = useState<{ posting: Transaction; wallet: string; currency: string } | null>(null)
  const [undone, setUndone] = useState(false)
  const [error, setError] = useState('')
  const wallets = useMoneyStore(state => state.wallets)
  const choices = commandWallets(wallets, command.currency)
  const wallet = choices.find(candidate => candidate.id === draft.walletId)
  const currency = draft.amountCurrency
  const locale = bn ? 'bn-BD' : 'en-BD'
  const money = (value: number, code: string) => new Intl.NumberFormat(moneyLocale(code, bn), { style: 'currency', currency: code }).format(value)

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [receipt, undone])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || receipt) return
    submitting.current = true
    setError('')
    try {
      const saved = saveIncomeReview(review.id, draft)
      if ('posting' in saved) {
        setReceipt({ posting: saved.posting, wallet: wallet?.name ?? '', currency: currency ?? '' })
        onApplied()
        return
      }
      if ('error' in saved) setError(saved.error)
      else {
        const issues = {
          amount: t('Enter one positive amount with up to two decimal places.', 'দশমিকের পর সর্বোচ্চ দুই ঘরসহ শূন্যের চেয়ে বেশি পরিমাণ লিখুন।'),
          wallet: t('Choose an available wallet.', 'চালু একটি ওয়ালেট বেছে নিন।'),
          currency: t('The reviewed currency no longer matches this wallet. Reselect the wallet to review it again.', 'ওয়ালেটের মুদ্রা বদলেছে। আবার যাচাই করতে ওয়ালেট পুনরায় বেছে নিন।'),
          category: t('Choose an income category.', 'আয়ের একটি বিভাগ বেছে নিন।'),
          date: t('Enter a valid date.', 'সঠিক তারিখ দিন।'),
          future: t('An income entry cannot be dated in the future.', 'ভবিষ্যতের তারিখে আয় নথিভুক্ত করা যাবে না।'),
        }
        setError(issues[saved.issue as keyof typeof issues] ?? t('Review the entry before saving.', 'সেভ করার আগে তথ্য যাচাই করুন।'))
      }
    } catch {
      setError(t('The save could not be verified. Check Money before trying again.', 'সেভ হয়েছে কি না নিশ্চিত নয়। আবার চেষ্টা করার আগে Money-তে দেখুন।'))
    }
    submitting.current = false
  }

  function undo() {
    if (!receipt || undone) return
    try {
      const failure = undoIncomeReview(receipt.posting)
      if (failure) setError(failure)
      else { setError(''); setUndone(true) }
    } catch {
      setError(t('The undo could not be verified. Check Money before trying again.', 'ফেরানো হয়েছে কি না নিশ্চিত নয়। আগে Money-তে দেখুন।'))
    }
  }

  if (receipt) return <section className="cmd-body cmd-stage" aria-labelledby={`${uid}-result`}>
    <div className="cmd-summary">
      <span className="cmd-mark" aria-hidden="true"><Check size={21} /></span>
      <h3 ref={heading} tabIndex={-1} id={`${uid}-result`}>{undone ? t('Income undone', 'আয় ফেরানো হয়েছে') : t('Income added', 'আয় যোগ হয়েছে')}</h3>
      <p role="status" className="cmd-receipt">{undone ? t('Change reversed', 'পরিবর্তন ফেরানো হয়েছে') : t('Saved to Money', 'Money-তে সেভ হয়েছে')}</p>
      <p className="cmd-summary-value">{money(receipt.posting.amount, receipt.currency)}</p>
      <p className="cmd-muted"><bdi>{receipt.wallet}</bdi> · <time dateTime={receipt.posting.date}>{new Date(`${receipt.posting.date}T12:00:00`).toLocaleDateString(locale)}</time></p>
      <p className="cmd-muted">{undone ? t('This entry was removed and the wallet was updated.', 'এন্ট্রিটি সরানো হয়েছে এবং ওয়ালেটের হিসাব বদলেছে।')
        : t('The wallet and ledger were updated together.', 'ওয়ালেট ও লেনদেনের হিসাব একসঙ্গে আপডেট হয়েছে।')}</p>
    </div>
    {error && <p className="cmd-feedback" role="alert">{error}</p>}
    <div className="cmd-actions">
      {!undone && <button type="button" className="cmd-button" onClick={undo}><Undo2 size={16} aria-hidden="true" />{t('Undo income', 'আয় ফেরান')}</button>}
      <Link href="/money/" prefetch={false} className="cmd-button" onClick={onDismiss}>{t('View Money', 'Money দেখুন')}</Link>
      <button type="button" className="cmd-button cmd-primary" onClick={onNext}>{t('New command', 'নতুন কমান্ড')}</button>
    </div>
  </section>

  const amount = parseMoneyInput(draft.amount)
  return <section className="cmd-body cmd-stage" aria-labelledby={`${uid}-title`}>
    <div className="cmd-summary">
      <span className="cmd-mark" aria-hidden="true"><ArrowDownLeft size={21} /></span>
      <h3 ref={heading} tabIndex={-1} id={`${uid}-title`}>{t('Review income', 'আয় যাচাই করুন')}</h3>
      <p className="cmd-receipt">{t('Not saved yet', 'এখনও সেভ হয়নি')}</p>
      <p className="cmd-summary-value">{currency && Number.isFinite(amount) && amount > 0 ? money(amount, currency) : draft.amount}</p>
      <p className="cmd-muted">{t('Record money already received. This does not move money or convert currency.', 'শুধু পাওয়া টাকা নথিভুক্ত হবে। টাকা পাঠানো বা মুদ্রা রূপান্তর করা হবে না।')}</p>
    </div>
    <form className="cmd-stack" onSubmit={submit}>
      <div className="cmd-form-fields">
        <label className="cmd-form-field"><span className="cmd-field-label">{t('Amount', 'পরিমাণ')}{currency ? ` (${currency})` : ''}</span>
          <input className="cmd-field" inputMode="decimal" maxLength={24} value={draft.amount} required onChange={event => { setDraft({ ...draft, amount: event.target.value }); setError('') }} />
        </label>
        <label className="cmd-form-field"><span className="cmd-field-label">{t('Wallet', 'ওয়ালেট')}</span>
          <select className="cmd-field" required value={wallet?.id ?? ''} onChange={event => {
            const selected = choices.find(candidate => candidate.id === event.target.value)
            setDraft({ ...draft, walletId: selected?.id ?? '', amountCurrency: command.currency ?? walletCode(selected) }); setError('')
          }}><option value="">{t('Choose wallet', 'ওয়ালেট বেছে নিন')}</option>
            {choices.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} ({walletCode(candidate)})</option>)}
          </select>
        </label>
        <label className="cmd-form-field"><span className="cmd-field-label">{t('Date', 'তারিখ')}</span>
          <input className="cmd-field" type="date" max={todayISO()} value={draft.date} required onChange={event => { setDraft({ ...draft, date: event.target.value }); setError('') }} />
        </label>
        <label className="cmd-form-field"><span className="cmd-field-label">{t('Category', 'বিভাগ')}</span>
          <select className="cmd-field" value={draft.category} onChange={event => { setDraft({ ...draft, category: event.target.value as typeof draft.category }); setError('') }}>
            {INCOME_CATEGORIES.map(category => <option key={category} value={category}>{CATEGORY_META[category]?.[bn ? 'labelBn' : 'labelEn'] ?? category}</option>)}
          </select>
        </label>
      </div>
      <label className="cmd-form-field"><span className="cmd-field-label">{t('Note (optional)', 'নোট (ঐচ্ছিক)')}</span>
        <input className="cmd-field" maxLength={180} value={draft.note} onChange={event => setDraft({ ...draft, note: event.target.value })} />
      </label>
      {!choices.length && <p className="cmd-feedback" role="status">{command.currency
        ? t(`No ${command.currency} wallet is available. Add one in Money.`, `${command.currency} মুদ্রার ওয়ালেট নেই। Money থেকে যোগ করুন।`)
        : t('No usable wallet is available. Add one in Money.', 'চালু ওয়ালেট নেই। Money থেকে যোগ করুন।')}</p>}
      {error && <p className="cmd-feedback" role="alert">{error}</p>}
      <div className="cmd-actions">
        <button type="button" className="cmd-button" onClick={onEdit}>{t('Edit command', 'কমান্ড বদলান')}</button>
        {!choices.length && <Link href="/money/" prefetch={false} onClick={onDismiss} className="cmd-button">{t('Open Money', 'Money খুলুন')}</Link>}
        <button type="submit" className="cmd-button cmd-primary" disabled={!wallet}>{t('Save income', 'আয় সেভ করুন')}</button>
      </div>
    </form>
  </section>
}
