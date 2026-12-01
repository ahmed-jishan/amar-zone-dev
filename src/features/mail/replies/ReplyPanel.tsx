'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Inbox, RefreshCw, Reply } from 'lucide-react'
import PostDialog from '../PostDialog'
import { problem } from '../mailFormat'
import type { ReplyCard, ReplyDecision } from './types'
import './replies.css'

type Props = {
  email: string; bn: boolean; enabled: boolean; tracked: number; cards: ReplyCard[]; unavailable: number
  checkedAt: number | null; busy: boolean; error: string
  onEnable: () => void; onDisable: () => void; onCheck: () => void; onCancel: () => void
  onOpen: (card: ReplyCard) => void; onDecision: (card: ReplyCard, decision: ReplyDecision) => void
}

const locales = ['en-GB', 'bn-BD'] as const
const dates = locales.map(locale => ({
  day: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }),
  instant: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
}))

function ReplyTime({ value, bn, empty }: { value: number | string | null; bn: boolean; empty: string }) {
  const day = typeof value === 'string'
  const date = value === null ? null : new Date(day ? `${value}T00:00:00Z` : value)
  if (!date || !Number.isFinite(date.getTime())) return <>{empty}</>
  const iso = date.toISOString()
  if (day && iso.slice(0, 10) !== value) return <>{empty}</>
  return <time dateTime={day ? value : iso}>{dates[bn ? 1 : 0][day ? 'day' : 'instant'].format(date)}</time>
}

function subscribeConnection(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change) }
}
const isOffline = () => navigator.onLine === false
const serverOffline = () => false

function run(action: () => void, report: (message: string) => void, bn: boolean) {
  report('')
  try { action(); return true }
  catch (err) { report(problem(err, bn)); return false }
}

export default function ReplyPanel(props: Props) {
  // Feedback and any open confirmation belong to the current mailbox only.
  return <MailboxReplies key={props.email} {...props} />
}

function MailboxReplies({ email, bn, enabled, tracked, cards, unavailable, checkedAt, busy, error, onEnable, onDisable, onCheck, onCancel, onOpen, onDecision }: Props) {
  const uid = useId(), heading = useRef<HTMLHeadingElement>(null), results = useRef<HTMLHeadingElement>(null)
  const offline = useSyncExternalStore(subscribeConnection, isOffline, serverOffline)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState<{ title: string; decision: ReplyDecision } | null>(null)
  const t = (en: string, bnText: string) => bn ? bnText : en
  const count = (value: number) => value.toLocaleString(locales[bn ? 1 : 0])
  const checking = enabled && busy, noSetup = tracked === 0 && unavailable === 0
  const checked = checkedAt !== null && Number.isFinite(new Date(checkedAt).getTime())
  const EmptyHeading = enabled ? 'h4' : 'h3'
  let empty: [string, string] | undefined
  if ((!enabled || !cards.length) && !checking && !error && !actionError) {
    if (noSetup) empty = [t('No linked follow-ups yet', 'এখনও লিংক করা ফলো-আপ নেই'),
      t('Open a message in this mailbox and select Follow up. Choose Waiting for a reply and turn on Keep a conversation link on this device.',
        'এই মেইলবক্সে একটি চিঠি খুলে ফলো-আপ রাখুন বেছে নিন। উত্তরের অপেক্ষায় বেছে নিয়ে এই ডিভাইসে কথোপকথনের লিংক রাখুন।')]
    else if (enabled && !offline && !unavailable) empty = checked
      ? [t('No new replies to review', 'যাচাই করার মতো নতুন উত্তর নেই'), t('No new replies were found for these follow-ups.', 'এই ফলো-আপগুলোর জন্য নতুন কোনো উত্তর পাওয়া যায়নি।')]
      : [t('No replies checked yet', 'এখনও উত্তর যাচাই হয়নি'), t('Use Check replies now to look for new replies to these follow-ups.', 'এই ফলো-আপগুলোর নতুন উত্তর দেখতে এখন উত্তর যাচাই করুন বেছে নিন।')]
  }

  useEffect(() => { if (notice) results.current?.focus() }, [notice])

  function review(card: ReplyCard, decision: ReplyDecision) {
    setNotice(null)
    onDecision(card, decision)
    setNotice({ title: card.title, decision })
  }

  return <section className="replies-panel" lang={bn ? 'bn' : 'en'} aria-labelledby={`${uid}-heading`}>
    <header className="replies-mast">
      <div>
        <p className="post-eyebrow">{t('Postroom / Follow-ups', 'ডাকঘর / ফলো-আপ')}</p>
        <h2 id={`${uid}-heading`} ref={heading} tabIndex={-1}>{t('Reply Tracker', 'উত্তর ট্র্যাকার')}</h2>
        <p className="replies-account"><Inbox size={15} aria-hidden="true" /><bdi dir="ltr">{email}</bdi></p>
      </div>
      <span className="replies-seal" aria-hidden="true"><Reply size={26} strokeWidth={1.5} /></span>
    </header>

    <div className="replies-controls">
      <strong>{enabled ? t('Reply checks are on for this mailbox.', 'এই মেইলবক্সে উত্তর যাচাই চালু আছে।') : t('Reply checks are off for this mailbox.', 'এই মেইলবক্সে উত্তর যাচাই বন্ধ আছে।')}</strong>
      <div id={`${uid}-scope`} className="replies-scope">
        <p>{t('Postroom checks only active follow-ups linked to this mailbox and set to Waiting for a reply. It checks when you return while connected, not when the app is closed.',
          'ডাকঘর শুধু এই মেইলবক্সে লিংক করা সক্রিয় ফলো-আপ দেখে, যেগুলো উত্তরের অপেক্ষায় আছে। সংযোগ থাকা অবস্থায় ফিরে এলে যাচাই হয়, অ্যাপ বন্ধ থাকলে নয়।')}</p>
        <p>{t('Checks use message metadata only. They never open message bodies, mark mail as read, or change tasks.',
          'যাচাইয়ে শুধু চিঠির মেটাডেটা দেখা হয়। চিঠির মূল লেখা খোলা হয় না, চিঠি পঠিত হয় না এবং কোনো কাজ বদলায় না।')}</p>
      </div>
      <div className="post-tool-row">
        <button type="button" className={checking ? 'post-btn' : 'post-btn post-btn--ink'}
          aria-describedby={!enabled ? `${uid}-scope` : undefined} disabled={enabled && !checking && (offline || tracked === 0)}
          onClick={() => { setNotice(null); run(checking ? onCancel : enabled ? onCheck : onEnable, setActionError, bn) }}>
          {!checking && <RefreshCw size={16} aria-hidden="true" />}
          {checking ? t('Cancel check', 'যাচাই বাতিল করুন') : enabled ? t('Check replies now', 'এখন উত্তর যাচাই করুন') : t('Enable reply checks', 'উত্তর যাচাই চালু করুন')}
        </button>
        {enabled && <button type="button" className="post-text-btn" onClick={() => {
          setNotice(null)
          if (run(onDisable, setActionError, bn)) heading.current?.focus({ preventScroll: true })
        }}>{t('Turn off reply checks', 'উত্তর যাচাই বন্ধ করুন')}</button>}
      </div>
      {enabled && <div className="replies-check-meta">
        <p>{t('Follow-ups tracked: ', 'ফলো-আপের সংখ্যা: ')}{count(tracked)}</p>
        <p role="status">{t('Last check: ', 'শেষ যাচাই: ')}<ReplyTime value={checkedAt} bn={bn} empty={t('Not checked yet', 'এখনও যাচাই হয়নি')} /></p>
      </div>}
    </div>

    <div className="replies-feedback" role="status">
      {offline && <p className="post-notice">{t('You are offline. Reconnect to check replies or open mail.', 'ইন্টারনেট সংযোগ নেই। উত্তর যাচাই বা চিঠি খুলতে আবার সংযোগ দিন।')}</p>}
      {checking && <p className="post-notice">{t('Checking replies…', 'উত্তর যাচাই হচ্ছে…')}</p>}
      {enabled && unavailable > 0 && <p className="post-notice replies-partial">
        <strong>{checked ? t('Partial check', 'আংশিক যাচাই') : t('Linked sources unavailable', 'লিংক করা চিঠি পাওয়া যাচ্ছে না')}:</strong>{' '}
        {t(`${count(unavailable)} ${unavailable === 1 ? 'follow-up' : 'follow-ups'} could not be checked. The linked mail may be missing, invalid, or unavailable. No other mailbox was searched.`,
          `${count(unavailable)}টি ফলো-আপ যাচাই করা যায়নি। লিংক করা চিঠি মুছে যেতে পারে, লিংকটি ভুল হতে পারে, অথবা চিঠি এখন খোলা যাচ্ছে না। অন্য কোনো মেইলবক্সে খোঁজা হয়নি।`)}
      </p>}
    </div>
    {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
    {actionError && actionError !== error && <p className="post-notice post-notice--error" role="alert">{actionError}</p>}

    {enabled && <h3 className="replies-results-heading" ref={results} tabIndex={-1}>{t('Replies to review', 'যাচাই করার উত্তর')}</h3>}
    <div className="replies-feedback" role="status">
      {enabled && notice && <p className="post-notice"><bdi>{notice.title}</bdi>{': '}{notice.decision === 'reply'
        ? t('Moved to Needs reply. The due date and reminder are unchanged.', 'উত্তর দিতে হবে তালিকায় সরানো হয়েছে। তারিখ ও রিমাইন্ডার বদলায়নি।')
        : notice.decision === 'wait' ? t('Shown replies acknowledged. This follow-up is still waiting on the same schedule.', 'দেখানো উত্তরগুলো দেখা হয়েছে বলে রাখা হয়েছে। ফলো-আপ একই সময়সূচিতে অপেক্ষায় আছে।')
        : t('Follow-up marked complete. Nothing was deleted.', 'ফলো-আপ সম্পন্ন হয়েছে। কিছুই মুছে ফেলা হয়নি।')}</p>}
      {empty && <div className="replies-empty"><EmptyHeading>{empty[0]}</EmptyHeading><p>{empty[1]}</p></div>}
    </div>
    {enabled && cards.length > 0 && <>
      <p className="replies-reader-note">{t('Opening a reply uses the mail reader and may mark it as read.', 'উত্তর খুললে মেইল রিডারে চিঠিটি দেখা যাবে এবং সেটি পঠিত হিসেবে চিহ্নিত হতে পারে।')}</p>
      <ul className="replies-slips">
        {cards.map(card => <li key={card.taskId}><ReplySlip card={card} email={email} bn={bn} offline={offline} checking={checking}
          onOpen={current => { setNotice(null); onOpen(current) }} onDecision={review} /></li>)}
      </ul>
    </>}
  </section>
}

function ReplySlip({ card, email, bn, offline, checking, onOpen, onDecision }: Pick<Props, 'email' | 'bn' | 'onOpen' | 'onDecision'> & { card: ReplyCard; offline: boolean; checking: boolean }) {
  const uid = useId()
  const [finish, setFinish] = useState<ReplyCard | null>(null)
  const [error, setError] = useState('')
  const t = (en: string, bnText: string) => bn ? bnText : en
  const count = card.count.toLocaleString(locales[bn ? 1 : 0])
  const dependency = t('Finish the required tasks first.', 'আগে প্রয়োজনীয় কাজগুলো শেষ করুন।')
  const waitForCheck = t('Wait for the check to finish or cancel it before changing this follow-up.', 'ফলো-আপ বদলানোর আগে যাচাই শেষ হওয়া পর্যন্ত অপেক্ষা করুন অথবা যাচাই বাতিল করুন।')
  const choices = [
    ['reply', t('My reply is due', 'আমার উত্তর বাকি'), t('Move the task to Needs reply. Keep its due date and reminder.', 'কাজটি উত্তর দিতে হবে তালিকায় সরান। কাজের তারিখ ও রিমাইন্ডার একই থাকবে।')],
    ['wait', t('Keep waiting', 'অপেক্ষায় রাখুন'), t('Acknowledge all replies shown for this task. It stays waiting on the same schedule.', 'এই কাজের সব দেখানো উত্তর দেখা হয়েছে বলে রাখুন। কাজটি একই সময়সূচিতে অপেক্ষায় থাকবে।')],
    ['done', t('Finish follow-up', 'ফলো-আপ সম্পন্ন করুন'), t('Mark the task complete without deleting it or changing any mail.', 'কাজটি সম্পন্ন হিসেবে চিহ্নিত করুন। কাজটি মুছবে না, কোনো চিঠিও বদলাবে না।')],
  ] as const

  return <article className="replies-slip" aria-labelledby={`${uid}-title`}>
    <header className="replies-slip-head">
      <h4 id={`${uid}-title`} dir="auto">{card.title}</h4>
      <span className="replies-count">{t(`${count} ${card.count === 1 ? 'reply' : 'replies'}`, `${count}টি উত্তর`)}</span>
    </header>
    <dl className="replies-dates">
      <div><dt>{t('Latest reply received', 'সর্বশেষ উত্তর এসেছে')}</dt><dd><ReplyTime value={card.receivedAt} bn={bn} empty={t('Time unavailable', 'সময় জানা নেই')} /></dd></div>
      {card.dueDate && <div><dt>{t('Task due date', 'কাজের নির্ধারিত তারিখ')}</dt><dd><ReplyTime value={card.dueDate} bn={bn} empty={t('Date unavailable', 'তারিখ জানা নেই')} /></dd></div>}
    </dl>
    <div className="post-tool-row replies-slip-actions">
      <button type="button" className="post-btn post-btn--ink" aria-haspopup="dialog" disabled={offline} onClick={() => run(() => onOpen(card), setError, bn)}>
        <ArrowUpRight size={16} aria-hidden="true" />{t('Open reply', 'উত্তর খুলুন')}
      </button>
      <Link className="post-text-btn" href={`/tasks/?task=${encodeURIComponent(card.taskId)}`} prefetch={false}>{t('Open original task', 'মূল কাজটি খুলুন')}</Link>
    </div>
    <details className="replies-review">
      <summary>{t('Review follow-up', 'ফলো-আপ পর্যালোচনা করুন')}</summary>
      {checking && <p className="replies-choice-lock">{waitForCheck}</p>}
      <ul className="replies-choices" aria-label={t('Follow-up decisions', 'ফলো-আপের সিদ্ধান্ত')}>
        {choices.map(([decision, label, description]) => <li key={decision}>
          <button type="button" className="post-btn" disabled={checking || (decision === 'done' && !card.canFinish)}
            aria-haspopup={decision === 'done' ? 'dialog' : undefined} aria-describedby={`${uid}-${decision}`}
            onClick={() => {
              // Confirm the exact group shown when the dialog opened, not a later scan result.
              if (decision === 'done') { setError(''); setFinish(card) }
              else run(() => onDecision(card, decision), setError, bn)
            }}>{label}</button>
          <p id={`${uid}-${decision}`}>{description}{decision === 'done' && !card.canFinish && <> <strong>{dependency}</strong></>}</p>
        </li>)}
      </ul>
    </details>
    {!finish && error && <p className="post-notice post-notice--error" role="alert">{error}</p>}

    {finish && <PostDialog bn={bn} caption={email} title={t('Finish this follow-up?', 'এই ফলো-আপটি সম্পন্ন করবেন?')} onClose={() => { setFinish(null); setError('') }}>
      <div className="post-dialog-pad replies-confirm">
        <strong dir="auto">{finish.title}</strong>
        <p>{t('This marks the task complete. The task stays in Tasks, and no email is changed or deleted.', 'এতে কাজটি সম্পন্ন হিসেবে চিহ্নিত হবে। কাজটি কাজের তালিকায় থাকবে এবং কোনো চিঠি বদলাবে বা মুছবে না।')}</p>
        {checking && <p id={`${uid}-checking`}>{waitForCheck}</p>}
        {!card.canFinish && <p id={`${uid}-blocked`}>{dependency}</p>}
        <div className="post-tool-row">
          <button type="button" className="post-btn" onClick={() => { setFinish(null); setError('') }}>{t('Cancel', 'বাতিল')}</button>
          <button type="button" className="post-btn post-btn--ink" disabled={checking || !card.canFinish}
            aria-describedby={checking ? `${uid}-checking` : !card.canFinish ? `${uid}-blocked` : undefined}
            onClick={() => { if (run(() => onDecision(finish, 'done'), setError, bn)) setFinish(null) }}>{t('Confirm finish', 'সম্পন্ন করা নিশ্চিত করুন')}</button>
        </div>
        {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
      </div>
    </PostDialog>}
  </article>
}
