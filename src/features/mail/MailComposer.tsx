'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Feather, LockKeyhole, Send, Stamp, X } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import { composeNotice, letterLimits, openLetter, type ComposeSeed, type LetterFields, type LetterSession } from '@/lib/mail/gmailCompose'
import './composer.css'

export type { ComposeSeed } from '@/lib/mail/gmailCompose'
type Props = {
  account: MailAccount; bn: boolean; seed: ComposeSeed; onClose: () => void; onSaved: () => void; onSent: () => void
  initialFields?: Readonly<LetterFields>; onInterrupted?: (fields: Readonly<LetterFields>) => void; onDiscard?: () => void; onWriteStart?: () => void
}
type Action = 'save' | 'send'
const textCopy = ({ to, cc, bcc, subject, body }: Readonly<LetterFields>) => Object.freeze({ to, cc, bcc, subject, body })
const differs = (a: Readonly<LetterFields>, b: Readonly<LetterFields>) => a.to !== b.to || a.cc !== b.cc || a.bcc !== b.bcc || a.subject !== b.subject || a.body !== b.body

export default function MailComposer(props: Props) {
  const { account, seed } = props
  const id = seed.kind === 'draft' ? seed.id : seed.kind === 'new' ? '' : seed.message.id
  return <ComposeSheet key={JSON.stringify([account.id, account.email, seed.kind, id])} {...props} />
}

function ComposeSheet({ account, bn, seed, onClose, onSaved, onSent, initialFields, onInterrupted, onDiscard, onWriteStart }: Props) {
  const t = (en: string, bangla: string) => bn ? bangla : en
  const [origin] = useState(() => {
    let lease: AbortSignal | null = null
    try { lease = gmailAuth.signalFor(account) } catch { /* Inactive accounts must not expose an old seed. */ }
    const restored = lease && !lease.aborted && seed.kind === 'new' && initialFields ? textCopy(initialFields) : null
    return { account, seed, bn, lease, restored }
  })
  const [session, setSession] = useState<LetterSession | null>(null), [fields, setFields] = useState<LetterFields | null>(null)
  const [copies, setCopies] = useState(false), [stage, setStage] = useState<'write' | 'review' | 'discard'>('write')
  const [busy, setBusy] = useState<Action | 'check' | null>(null), [uncertain, setUncertain] = useState<Action | null>(null)
  const [notFound, setNotFound] = useState(false), [error, setError] = useState<unknown>(null)
  const dialog = useRef<HTMLDialogElement>(null), toInput = useRef<HTMLInputElement>(null), messageInput = useRef<HTMLTextAreaElement>(null)
  const firstAction = useRef<HTMLButtonElement>(null), lock = useRef(false), lifetime = useRef<AbortController | null>(null)
  const callbacks = useRef({ onClose, onInterrupted }), requestBack = useRef<() => boolean>(() => true)
  const handoff = useRef<{ edits: Readonly<LetterFields> | null; possibleWrite: boolean; closed: boolean }>({ edits: null, possibleWrite: false, closed: false })
  const prefix = useId(), active = Boolean(origin.lease && !origin.lease.aborted)
  const dirty = Boolean(session && fields && (origin.restored || differs(fields, session.fields)))
  const editable = active && session && !session.readOnly && fields
  const title = seed.kind === 'reply' ? t('Reply', 'উত্তর লিখুন') : seed.kind === 'forward' ? t('Forward a letter', 'চিঠি ফরওয়ার্ড করুন')
    : seed.kind === 'draft' ? t('Gmail draft', 'Gmail-এর খসড়া') : t('New letter', 'নতুন চিঠি')

  function leave(discard = false) {
    if (handoff.current.closed) return
    handoff.current.closed = true; handoff.current.edits = null; lifetime.current?.abort()
    try { if (discard) onDiscard?.() } finally { onClose() }
  }
  function dismiss() {
    if (lock.current) return false
    if (stage !== 'write') { setStage('write'); return false }
    if (dirty || uncertain) { setStage('discard'); return false }
    leave(); return true
  }
  useLayoutEffect(() => { callbacks.current = { onClose, onInterrupted }; requestBack.current = dismiss })

  useLayoutEffect(() => {
    const el = dialog.current, opener = document.activeElement
    el?.showModal()
    return () => { el?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }) }
  }, [])

  useLayoutEffect(() => {
    const job = new AbortController(), lease = origin.lease
    lifetime.current = job
    const buffer = handoff.current
    const end = () => {
      if (job.signal.aborted || buffer.closed) return
      const edits = !lock.current && !buffer.possibleWrite ? buffer.edits : null
      buffer.closed = true; buffer.edits = null; job.abort(); setFields(null); setSession(null)
      try { if (edits) callbacks.current.onInterrupted?.(textCopy(edits)) } finally { callbacks.current.onClose() }
    }
    if (!lease || lease.aborted) { end(); return }
    lease.addEventListener('abort', end, { once: true })
    void openLetter(origin.account, origin.seed, job.signal, origin.bn).then(sheet => {
      if (job.signal.aborted || lease.aborted || sheet.lease !== lease) return
      const start = origin.restored ?? sheet.fields
      buffer.edits = origin.restored
      setSession(sheet); setFields(start); setCopies(Boolean(start.cc || start.bcc))
    }).catch(err => { if (!job.signal.aborted && !lease.aborted) setError(err) })
    return () => { lease.removeEventListener('abort', end); job.abort(); buffer.edits = null }
  }, [origin])

  // Browser Back stays on the mailbox; native Back uses the same guard via data-back-dismiss.
  useEffect(() => {
    let disposed = false, armed = false
    const url = location.href, stamp = `${prefix}:${Date.now()}`
    const arm = () => { history.pushState({ ...history.state, postroomLetter: stamp }, '', url); armed = true }
    const back = () => {
      if (!armed || history.state?.postroomLetter === stamp || location.href !== url) return
      armed = false
      if (!requestBack.current()) arm()
    }
    queueMicrotask(() => { if (!disposed) { arm(); window.addEventListener('popstate', back) } })
    return () => {
      disposed = true; window.removeEventListener('popstate', back)
      if (armed && location.href === url && history.state?.postroomLetter === stamp) history.back()
    }
  }, [prefix])

  useEffect(() => {
    if (!dirty && !busy && !uncertain) return
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty, busy, uncertain])

  useEffect(() => {
    if (stage !== 'write' || uncertain) firstAction.current?.focus()
    else if (session) (origin.seed.kind === 'reply' || origin.seed.kind === 'draft' ? messageInput : toInput).current?.focus({ preventScroll: true })
  }, [session, origin, stage, uncertain])

  function current() {
    if (!session || !lifetime.current || lifetime.current.signal.aborted || session.lease.aborted) return false
    try { return gmailAuth.signalFor(account) === session.lease } catch { return false }
  }
  function change(k: keyof LetterFields, value: string) {
    if (lock.current || uncertain || !session || session.readOnly || session.lease.aborted || !lifetime.current || lifetime.current.signal.aborted) return
    const next = { ...(handoff.current.edits ?? session.fields), [k]: value }
    // signalFor can synchronously discover expiry during this very input event, before React commits it.
    handoff.current.edits = origin.restored || differs(next, session.fields) ? next : null
    if (current()) { setFields(next); setError(null) }
  }
  async function act(action: Action | 'check') {
    if (lock.current || !fields || !session || !current()) return
    lock.current = true; setBusy(action); setError(null); setNotFound(false)
    const priorWrite = handoff.current.possibleWrite
    let accepted: Action | null = null
    try {
      if (action === 'check') {
        const matched = await session.reconcile()
        if (!current()) return
        if (matched) accepted = uncertain
        else setNotFound(true)
      } else {
        handoff.current.possibleWrite = true
        onWriteStart?.()
        if (!current()) return
        const result = await session.submit(action, fields)
        if (!current()) return
        if (result === 'accepted') accepted = action
        else { setStage('write'); setUncertain(action) }
      }
    } catch (err) {
      // These submit failures are pre-write validation/revision checks. Never re-arm on a provider refusal or an unknown error.
      if (action !== 'check' && ['address', 'duplicate', 'recipient', 'limit', 'header', 'thread', 'changed'].includes((err as { code?: string })?.code ?? '')) {
        handoff.current.possibleWrite = priorWrite
      }
      if (current()) { setStage('write'); setError(err) }
    } finally {
      if (!accepted) lock.current = false
      if (current()) setBusy(null)
    }
    if (accepted && current()) { try { if (accepted === 'send') onSent(); else onSaved() } finally { leave() } }
  }
  function review() {
    if (!fields || !session || !current() || lock.current) return
    try { session.review(fields); setError(null); setStage('review') } catch (err) { setError(err) }
  }

  const labels = { to: t('To', 'প্রাপক'), cc: t('Cc', 'অনুলিপি (Cc)'), bcc: t('Bcc', 'গোপন অনুলিপি (Bcc)') }
  const checkingSent = uncertain === 'send'
  return <dialog ref={dialog} className="post-theme post-compose" lang={bn ? 'bn' : 'en'} aria-labelledby={`${prefix}-title`}
    onCancel={e => { e.preventDefault(); dismiss() }}>
    <div className="letter-masthead">
      <div className="letter-imprint"><Stamp size={18} aria-hidden="true" /><span>{t('Postroom', 'ডাকঘর')}</span><i aria-hidden="true" /><small>{t('Correspondence', 'চিঠিপত্র')}</small></div>
      <button type="button" className="letter-close" data-back-dismiss aria-label={t('Close letter', 'চিঠিটি বন্ধ করুন')} disabled={Boolean(busy)} onClick={dismiss}><X size={19} aria-hidden="true" /></button>
    </div>
    <div className="letter-sheet">
      <header className="letter-heading"><div><p className="letter-kicker">{t('Writing desk', 'লেখার টেবিল')}</p><h2 id={`${prefix}-title`}>{title}</h2></div>
        <div className="letter-stamp" aria-hidden="true"><Feather size={23} strokeWidth={1.4} /></div></header>
      {active && <div className="letter-origin"><span>{session?.readOnly ? t('Mailbox', 'ডাকবাক্স') : t('From', 'প্রেরক')}</span><bdi>{account.email}</bdi></div>}
      {editable && origin.restored && <p className="letter-note" role="status">{t('Recovered from memory as a new letter. It is not linked to the earlier conversation or Gmail draft. Recovery does not save or send it.', 'এই পাতার অস্থায়ী স্মৃতি থেকে লেখাটি নতুন চিঠি হিসেবে ফিরিয়ে আনা হয়েছে। এটি আগের কথোপকথন বা Gmail-এর খসড়ার সঙ্গে যুক্ত নয়। ফিরিয়ে আনলে চিঠিটি সংরক্ষণ বা পাঠানো হয় না।')}</p>}
      {(!session || !active) && !error && <p className="letter-note" role="status">{t('Opening the letter…', 'চিঠি খোলা হচ্ছে…')}</p>}
      {session?.readOnly && active && <div className="letter-callout" role="status"><LockKeyhole size={20} aria-hidden="true" /><div>
        <h3>{t('Read-only draft', 'শুধু পড়ার জন্য খসড়া')}</h3>{fields?.subject && <p><bdi>{fields.subject}</bdi></p>}
        <p>{t('This editor cannot preserve all of this draft’s formatting, attachments or message details. Use Gmail to edit or send it. The original is unchanged.', 'এই সম্পাদকে খসড়ার বিন্যাস, সংযুক্তি বা সব তথ্য অক্ষুণ্ণ রাখা সম্ভব নয়। সম্পাদনা বা পাঠানোর জন্য Gmail ব্যবহার করুন। মূল খসড়াটি অপরিবর্তিত আছে।')}</p></div></div>}
      {editable && fields && stage === 'write' && <>
        <fieldset className="letter-fields" disabled={Boolean(busy || uncertain)}>
          <legend className="letter-sr">{t('Address and message', 'ঠিকানা ও বার্তা')}</legend>
          {(['to', 'cc', 'bcc'] as const).filter(k => k === 'to' || copies).map(k => <div className="letter-line" key={k}>
            <label htmlFor={`${prefix}-${k}`}>{labels[k]}</label><input id={`${prefix}-${k}`} ref={k === 'to' ? toInput : undefined} type="text" inputMode="email" autoCapitalize="none" autoComplete="off" spellCheck={false} dir="auto"
              value={fields[k]} maxLength={letterLimits.addresses} placeholder={k === 'to' ? t('Recipient email', 'প্রাপকের ইমেইল') : undefined}
              aria-describedby={`${prefix}-addresses`} onChange={e => change(k, e.target.value)} />
            {k === 'to' && <button type="button" className="letter-copies" aria-expanded={copies} disabled={Boolean(copies && (fields.cc || fields.bcc))}
              onClick={() => setCopies(v => !v)}>{t('Cc / Bcc', 'অনুলিপি / গোপন অনুলিপি')}</button>}
          </div>)}
          <span id={`${prefix}-addresses`} className="letter-sr">{t('Separate multiple addresses with commas.', 'একাধিক ঠিকানা কমা দিয়ে আলাদা করুন।')}</span>
          <div className="letter-line"><label htmlFor={`${prefix}-subject`}>{t('Subject', 'বিষয়')}</label><input id={`${prefix}-subject`} type="text" dir="auto" autoComplete="off" readOnly={Boolean(session?.threaded)}
            value={fields.subject} maxLength={letterLimits.subject} placeholder={t('Subject of the letter', 'চিঠির বিষয়')} onChange={e => change('subject', e.target.value)} /></div>
          {session?.threaded && <p className="letter-note">{t('The original subject is kept for this conversation.', 'এই কথোপকথনের জন্য মূল বিষয়টি অপরিবর্তিত থাকবে।')}</p>}
          {seed.kind === 'forward' && <p className="letter-note">{t('Only the text shown below will be forwarded. Attachments are not included.', 'শুধু নিচের লেখাটুকু ফরওয়ার্ড করা হবে। কোনো সংযুক্তি যাবে না।')}
            {seed.message.truncated && ` ${t('The original message is not shown in full.', 'মূল বার্তাটি এখানে সম্পূর্ণ দেখানো হয়নি।')}`}</p>}
          <label className="letter-bodylabel" htmlFor={`${prefix}-body`}>{t('Message', 'বার্তা')}</label>
          <textarea id={`${prefix}-body`} ref={messageInput} dir="auto" rows={6} value={fields.body} maxLength={letterLimits.body} autoComplete="off"
            placeholder={t('Write your letter here…', 'এখানে আপনার চিঠি লিখুন…')} onChange={e => change('body', e.target.value)} />
        </fieldset>
        {!uncertain && <p className="letter-note">{t('Nothing is saved automatically. Save a draft to keep it in Gmail.', 'স্বয়ংক্রিয়ভাবে কিছু সংরক্ষণ করা হয় না। Gmail-এ রাখতে খসড়াটি সংরক্ষণ করুন।')}</p>}
      </>}
      {editable && fields && stage === 'review' && <section className="letter-confirm" aria-labelledby={`${prefix}-review`}>
        <h3 id={`${prefix}-review`}>{t('Send this letter?', 'চিঠিটি পাঠাবেন?')}</h3>
        <dl>{(['to', 'cc', 'bcc'] as const).filter(k => fields[k].trim()).map(k => <div key={k}><dt>{labels[k]}</dt><dd dir="auto">{fields[k]}</dd></div>)}
          <div><dt>{t('Subject', 'বিষয়')}</dt><dd dir="auto">{fields.subject || t('(No subject)', '(বিষয় নেই)')}</dd></div></dl>
        <p>{fields.body.trim() ? t('Confirm to submit this letter to Gmail.', 'নিশ্চিত করলে চিঠিটি পাঠানোর জন্য Gmail-এ জমা হবে।') : t('The message body is empty.', 'বার্তার মূল অংশ খালি আছে।')}</p>
      </section>}
      {stage === 'discard' && <section className="letter-confirm" aria-labelledby={`${prefix}-discard`}>
        <h3 id={`${prefix}-discard`}>{uncertain ? t('Leave without verification?', 'যাচাই না করেই বের হবেন?') : t('Discard unsaved changes?', 'অসংরক্ষিত পরিবর্তন বাদ দেবেন?')}</h3>
        <p>{uncertain ? (checkingSent ? t('Check Sent before sending another copy. This request may already have succeeded.', 'আরেকটি কপি পাঠানোর আগে পাঠানো চিঠি দেখুন। আগের অনুরোধটি সফল হয়ে থাকতে পারে।')
          : t('Check your Gmail drafts before saving another copy.', 'আরেকটি কপি সংরক্ষণের আগে Gmail-এর খসড়াগুলো দেখুন।'))
          : t('Only the edits in this sheet will be lost. No Gmail draft will be deleted.', 'শুধু এখানে করা পরিবর্তনগুলো হারাবে। Gmail-এর কোনো খসড়া মুছে যাবে না।')}</p>
      </section>}
      {uncertain && stage === 'write' && <div className="letter-confirm" role="status">
        <h3>{checkingSent ? t('Send outcome unknown', 'পাঠানো হয়েছে কি না নিশ্চিত নয়') : t('Save outcome unknown', 'সংরক্ষণ হয়েছে কি না নিশ্চিত নয়')}</h3>
        <p>{checkingSent ? t('Gmail may have accepted this letter. Check Sent before sending another copy.', 'Gmail চিঠিটি গ্রহণ করে থাকতে পারে। আরেকটি কপি পাঠানোর আগে পাঠানো চিঠি দেখুন।')
          : t('Gmail may have saved this draft. Check Drafts before saving another copy.', 'Gmail খসড়াটি সংরক্ষণ করে থাকতে পারে। আরেকটি কপি সংরক্ষণের আগে খসড়াগুলো দেখুন।')}</p>
        {notFound && <p>{t('No verified match yet. Gmail search can take time; this does not mean the request failed.', 'এখনও কোনো নিশ্চিত মিল পাওয়া যায়নি। Gmail-এর অনুসন্ধানে সময় লাগতে পারে; এর অর্থ এই নয় যে অনুরোধটি ব্যর্থ হয়েছে।')}</p>}
      </div>}
      {Boolean(error) && <p className="letter-error" role="alert">{composeNotice(error, bn)}</p>}
      {busy && <p className="letter-note" role="status">{busy === 'check' ? t('Checking Gmail…', 'Gmail-এ যাচাই করা হচ্ছে…') : busy === 'send' ? t('Submitting to Gmail…', 'Gmail-এ জমা দেওয়া হচ্ছে…') : t('Saving in Gmail…', 'Gmail-এ সংরক্ষণ করা হচ্ছে…')}</p>}
    </div>
    <footer className="letter-actions">
      {stage === 'discard' ? <><button type="button" className="letter-btn" ref={firstAction} onClick={() => setStage('write')}>{uncertain ? t('Keep checking', 'যাচাই চালিয়ে যান') : t('Keep editing', 'লেখা চালিয়ে যান')}</button>
        <button type="button" className="letter-btn letter-danger" onClick={() => leave(!uncertain)}>{uncertain ? t('Close letter', 'চিঠিটি বন্ধ করুন') : t('Discard changes', 'পরিবর্তন বাদ দিন')}</button></>
      : stage === 'review' ? <><button type="button" className="letter-btn" ref={firstAction} disabled={Boolean(busy)} onClick={() => setStage('write')}>{t('Back to letter', 'চিঠিতে ফিরুন')}</button>
        <button type="button" className="letter-btn letter-primary" disabled={Boolean(busy)} onClick={() => void act('send')}><Send size={16} aria-hidden="true" />{t('Confirm send', 'পাঠানো নিশ্চিত করুন')}</button></>
      : uncertain ? <button type="button" className="letter-btn letter-primary" ref={firstAction} disabled={Boolean(busy)} onClick={() => void act('check')}>
        {checkingSent ? t('Check Sent', 'পাঠানো চিঠি যাচাই করুন') : t('Check Drafts', 'খসড়া যাচাই করুন')}</button>
      : editable ? <><button type="button" className="letter-btn" disabled={Boolean(busy)} onClick={() => void act('save')}>{t('Save draft', 'খসড়া সংরক্ষণ করুন')}</button>
        <button type="button" className="letter-btn letter-primary" disabled={Boolean(busy)} onClick={review}><Send size={16} aria-hidden="true" />{t('Send', 'পাঠান')}</button></>
      : <button type="button" className="letter-btn" onClick={dismiss}>{t('Close', 'বন্ধ করুন')}</button>}
    </footer>
  </dialog>
}
