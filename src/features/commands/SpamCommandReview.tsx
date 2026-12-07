'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { gmailAuth, gmailUnavailable, type MailAuthSnapshot } from '@/lib/mail/gmailAuth'
import { queueSpamReview } from './spamReviewRequest'

const empty: MailAuthSnapshot = { active: null, accounts: [], epoch: 0 }
const snapshot = () => gmailAuth.snapshot()
const subscribe = (listener: () => void) => gmailAuth.subscribe(listener)

export default function SpamCommandReview({ bn, email, onEdit, onDismiss }: {
  bn: boolean; email?: string; onEdit: () => void; onDismiss: () => void
}) {
  const uid = useId(), heading = useRef<HTMLHeadingElement>(null), launched = useRef(false)
  const t = (en: string, bengali: string) => bn ? bengali : en
  const router = useRouter()
  const state = useSyncExternalStore(subscribe, snapshot, () => empty)
  const [selection, setSelection] = useState<{ id: string; epoch: number } | null>(null)
  const [error, setError] = useState('')
  const unavailable = gmailUnavailable()
  const candidates = state.accounts.filter(item => item.connected && (!email || item.account.email.toLowerCase() === email.toLowerCase()))
  const account = candidates.length === 1 ? candidates[0].account
    : selection?.epoch === state.epoch ? candidates.find(item => item.account.id === selection.id)?.account : undefined

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { gmailAuth.hydrate() }, [])

  function openReview() {
    if (launched.current || !account || unavailable) return
    if (navigator.onLine === false) { setError(t('Connect to the internet to check Spam. Nothing was queued.', 'Spam দেখতে ইন্টারনেট চালু করুন। কোনো কাজ পরে চালানোর জন্য রাখা হয়নি।')); return }
    const fresh = gmailAuth.snapshot()
    if (fresh.epoch !== state.epoch || !fresh.accounts.some(item => item.connected && item.account.id === account.id && item.account.email === account.email)) {
      setError(t('The Gmail session changed. Choose the connected mailbox again.', 'Gmail সেশন বদলেছে। আবার সংযুক্ত মেইলবক্স বেছে নিন।'))
      return
    }
    try {
      if (fresh.active?.id !== account.id && !gmailAuth.switchAccount(account.id)) throw new Error()
      queueSpamReview(account)
      launched.current = true
      onDismiss()
      router.push('/mail/', { scroll: false })
    } catch {
      setError(t('Could not open this mailbox. Reconnect the same address in Mail. Nothing was moved.', 'এই ঠিকানা খোলা যায়নি। Mail-এ একই ঠিকানা আবার যুক্ত করুন। কোনো চিঠি সরানো হয়নি।'))
    }
  }

  return <section className="cmd-body cmd-stage" aria-labelledby={`${uid}-title`}>
    <div className="cmd-summary">
      <span className="cmd-mark" aria-hidden="true"><ShieldCheck size={21} /></span>
      <h3 ref={heading} tabIndex={-1} id={`${uid}-title`}>{t('Review Gmail Spam', 'Gmail-এর Spam যাচাই')}</h3>
      <p className="cmd-muted">{t('Mail will check Spam in the chosen mailbox first. Only a separate confirmation in Mail can move reviewed messages to Trash.', 'প্রথমে বাছাই করা মেইলবক্সের Spam যাচাই হবে। Mail-এ আলাদা করে নিশ্চিত করলেই শুধু যাচাই করা চিঠি ট্র্যাশে যাবে।')}</p>
    </div>
    {unavailable ? <p className="cmd-feedback" role="status">{bn ? 'এই বিল্ডে Gmail সংযোগ কনফিগার করা নেই। Money-এর কমান্ড ব্যবহার করা যাবে।' : unavailable}</p>
      : !candidates.length ? <p className="cmd-feedback" role="status">{email ? t('The requested address is not connected. No other mailbox will be checked.', 'বলা ঠিকানাটি সংযুক্ত নেই। অন্য কোনো মেইলবক্স দেখা হবে না।')
        : t('Connect a Gmail account in Mail first. No cleanup will start automatically after connecting.', 'আগে Mail-এ Gmail যুক্ত করুন। যুক্ত করার পরে নিজে থেকে পরিষ্কার শুরু হবে না।')}</p>
      : candidates.length === 1 ? <p className="cmd-feedback">{t('Mailbox:', 'মেইলবক্স:')} <bdi dir="ltr">{account?.email}</bdi></p>
        : <label className="cmd-form-field"><span className="cmd-field-label">{t('Gmail mailbox', 'Gmail মেইলবক্স')}</span>
          <select className="cmd-field" value={account?.id ?? ''} onChange={event => { setSelection({ id: event.target.value, epoch: state.epoch }); setError('') }}>
            <option value="">{t('Choose mailbox', 'মেইলবক্স বেছে নিন')}</option>
            {candidates.map(item => <option key={item.account.id} value={item.account.id}>{item.account.email}</option>)}
          </select>
        </label>}
    {error && <p className="cmd-feedback" role="alert">{error}</p>}
    <div className="cmd-actions">
      <button type="button" className="cmd-button" onClick={onEdit}>{t('Edit command', 'কমান্ড বদলান')}</button>
      {!candidates.length || unavailable ? <Link href="/mail/" prefetch={false} className="cmd-button" onClick={onDismiss}>{t('Open Mail', 'Mail খুলুন')}</Link>
        : <button type="button" className="cmd-button cmd-primary" disabled={!account} onClick={openReview}>{t('Review Spam in Mail', 'Mail-এ Spam যাচাই করুন')}<ArrowRight size={16} aria-hidden="true" /></button>}
    </div>
  </section>
}
