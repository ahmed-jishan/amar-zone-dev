'use client'

import { useEffect, useState } from 'react'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import type { MailDetail } from '@/lib/mail/mailbox'
import { todayISO } from '@/lib/utils/helpers'
import { CATEGORY_META, EXPENSE_CATEGORIES, TRANSLATIONS } from '@/features/money/constants'
import { managedPosting, parseMoneyInput } from '@/features/money/ledger'
import { useMoneyStore } from '@/features/money/store/moneyStore'
import { openReceiptReview, type ReceiptDraft } from './receipt'
import './receipt.css'

type Props = { account: MailAccount; mail: MailDetail; bn: boolean; onClose: () => void }
type Review = NonNullable<ReturnType<typeof openReceiptReview>>

export default function MailReceipt({ account, mail, bn, onClose }: Props) {
  const [session, setSession] = useState<{ account: MailAccount; mail: MailDetail; review: Review; life: AbortController } | null>()
  useEffect(() => {
    const life = new AbortController(), review = openReceiptReview(account, mail, life.signal)
    if (!review) { setSession(null); return }
    const end = () => { life.abort(); setSession(null) }
    review.lease.addEventListener('abort', end, { once: true })
    setSession({ account, mail, review, life })
    return () => { life.abort(); review.lease.removeEventListener('abort', end) }
  }, [account, mail])

  if (session === undefined || (session && (session.account !== account || session.mail !== mail))) return null
  if (!session || session.life.signal.aborted) return <div className="post-follow">
    <p className="post-smallprint" role="status">{bn ? 'সক্রিয় মেইলবক্সের চিঠি ছাড়া খরচ সংরক্ষণ করা যাবে না।' : 'A receipt can only be recorded from an open message in the active mailbox.'}</p>
    <button type="button" className="post-btn" onClick={onClose}>{bn ? 'চিঠিতে ফিরুন' : 'Back to message'}</button></div>
  return <ReceiptForm review={session.review} bn={bn} onClose={() => { session.life.abort(); onClose() }} />
}

function ReceiptForm({ review, bn, onClose }: Pick<Props, 'bn' | 'onClose'> & { review: Review }) {
  const t = TRANSLATIONS[bn ? 'bn' : 'en'], wallets = useMoneyStore(s => s.wallets)
  const [draft, setDraft] = useState<ReceiptDraft>(() => ({ ...review.hints, walletId: '', category: 'other', paid: false }))
  const [saved, setSaved] = useState(false), [error, setError] = useState('')
  const currencies = [...new Set([review.hints.currency, ...wallets.map(w => w.currency)].filter(c => /^[A-Z]{3}$/.test(c)))]
  const eligible = wallets.filter(w => w.currency === draft.currency), amount = parseMoneyInput(draft.amount)
  const possibleMatch = useMoneyStore(s => !!draft.walletId && !!draft.date && amount > 0 && s.transactions.some(row => row.type === 'expense'
    && row.status === 'completed' && !managedPosting(row) && row.walletId === draft.walletId && row.date === draft.date && row.amount === amount))
  function change(fields: Partial<ReceiptDraft>) { setError(''); setDraft(d => ({ ...d, paid: false, ...fields })) }

  if (saved || review.alreadyRecorded()) return <div className="post-follow">
    <p role="status">{saved ? (bn ? 'খরচটি Money-তে সংরক্ষিত হয়েছে।' : 'Expense saved in Money.')
      : (bn ? 'এই রসিদ থেকে খরচ ইতিমধ্যে সংরক্ষিত হয়েছে।' : 'An expense has already been recorded from this receipt.')}</p>
    <button type="button" className="post-btn" onClick={onClose}>{bn ? 'চিঠিতে ফিরুন' : 'Back to message'}</button></div>

  const title = bn ? 'পরিশোধিত রসিদ যাচাই করুন' : 'Review paid receipt'
  return <form className="post-follow post-receipt" aria-label={title} autoComplete="off" onSubmit={e => {
    e.preventDefault()
    const reason = review.save(draft, bn)
    if (reason) setError(reason); else setSaved(true)
  }}>
    <h4>{title}</h4>
    <p className="post-smallprint">{bn ? 'কত টাকা, কবে, কোন ওয়ালেট থেকে দিয়েছেন যাচাই করুন। এটি শুধু খরচের হিসাব, টাকা পাঠানো হবে না।' : 'Check how much you paid, when, and from which wallet. This records an expense; it does not send a payment.'}</p>
    <div className="post-receipt-grid">
      <label>{bn ? 'পরিশোধের মুদ্রা' : 'Payment currency'}<select required value={draft.currency} onChange={e => change({ currency: e.target.value, amount: '', walletId: '' })}>
        <option value="">{bn ? 'মুদ্রা বেছে নিন' : 'Choose currency'}</option>{currencies.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>{t.wallet}<select required disabled={!draft.currency || !eligible.length} value={draft.walletId} onChange={e => change({ walletId: e.target.value })}>
        <option value="">{bn ? 'ওয়ালেট বেছে নিন' : 'Choose wallet'}</option>{eligible.map(w => <option key={w.id} value={w.id}>{w.name} ({w.currency})</option>)}
      </select></label>
      <label>{t.amount}{draft.currency && ` (${draft.currency})`}<input type="text" inputMode="decimal" required value={draft.amount} placeholder="0.00" onChange={e => change({ amount: e.target.value })} /></label>
      <label>{bn ? 'পরিশোধের তারিখ' : 'Payment date'}<input type="date" required max={todayISO()} value={draft.date} onChange={e => change({ date: e.target.value })} /></label>
      <label>{t.category}<select required value={draft.category} onChange={e => change({ category: e.target.value })}>
        {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{bn ? CATEGORY_META[c].labelBn : CATEGORY_META[c].labelEn}</option>)}
      </select></label>
    </div>
    {draft.currency && !eligible.length && <p className="post-notice" role="status">{bn ? `Money-তে ${draft.currency} ওয়ালেট নেই। মুদ্রা রূপান্তর করা হয় না।` : `There is no ${draft.currency} wallet in Money. No exchange rate is assumed.`}</p>}
    {possibleMatch && <p className="post-notice" role="status">{bn ? 'এই ওয়ালেটে একই তারিখে একই অঙ্কের খরচ আছে। আলাদা পেমেন্ট না হলে আবার সংরক্ষণ করবেন না।' : 'This wallet already has an expense for the same amount and date. Only record this if it was a separate payment.'}</p>}
    <p className="post-smallprint">{bn ? 'Money ও তার ব্যাকআপে শুধু যাচাই করা খরচের তথ্য যাবে। চিঠির লেখা, ঠিকানা বা আইডি যাবে না।' : 'Only the reviewed expense goes into Money and its backups, not the email text, addresses or message ID.'}</p>
    <label className="post-receipt-paid"><input type="checkbox" required checked={draft.paid} onChange={e => change({ paid: e.target.checked })} />{bn ? 'আমি এই ওয়ালেট থেকে এই পরিমাণ টাকা পরিশোধ করেছি।' : 'I have already paid this amount from this wallet.'}</label>
    {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
    <div className="post-tool-row"><button type="button" className="post-btn" onClick={onClose}>{t.cancel}</button>
      <button type="submit" className="post-btn post-btn--ink" disabled={!draft.paid || !draft.walletId || !draft.amount || !draft.date}>{bn ? 'Money-তে খরচ সংরক্ষণ' : 'Save expense in Money'}</button></div>
  </form>
}
