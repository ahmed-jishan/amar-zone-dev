'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Inbox, ListChecks, ShieldCheck, Stamp, Trash2, Undo2 } from 'lucide-react'
import { gmailAuth, type MailAccount } from '@/lib/mail/gmailAuth'
import {
  GMAIL_BATCH_SIZE, GMAIL_PRESETS, GMAIL_REVIEW_LIMIT, GmailRecoveryLabelError, continueGmailOperation, getGmailHistory, getProtectedSenderRules,
  isGmailDeskKey, mailWriteDisabled, previewGmail, previewGmailSelection, setProtectedSender, trashGmailMatches,
  type GmailPreview, type MailHistory, type MailProgress,
} from '@/lib/mail/gmailCleaner'
import type { MailHeading } from './MailboxList'
import { subjectLine } from './mailFormat'
import './triage.css'

type Props = { account: MailAccount; bn: boolean; selection?: readonly string[]; listedMessage?: MailHeading; initialPreset?: 'spam'; reviewOnEntry?: boolean; fromCommand?: boolean; onRefresh: () => void; onBack: () => void }
type Confirmation = { kind: 'move'; preview: GmailPreview } | { kind: 'undo' | 'retry'; item: MailHistory }
type Task = Confirmation | { kind: 'review' } | { kind: 'protect'; sender: string; value: boolean }
type Notice = 'stopped' | 'stopped-write' | 'protected' | 'unprotected' | 'finished' | 'invalidated'
const bnTitles: Record<GmailPreview['presetId'], string> = {
  'promotions-6m': 'পুরোনো প্রচারমূলক চিঠি', 'social-3m': 'পুরোনো সামাজিক চিঠি', 'unread-1y': 'পুরোনো অপঠিত চিঠি',
  'large-10m': '১০ এমবির বেশি', spam: 'স্প্যাম', selection: 'বাছাই করা চিঠি',
}
const presetHints = {
  'promotions-6m': ['Older than 6 months', '৬ মাসের বেশি পুরোনো'], 'social-3m': ['Older than 3 months', '৩ মাসের বেশি পুরোনো'],
  'unread-1y': ['Older than a year and unread', 'এক বছরের বেশি পুরোনো ও অপঠিত'], 'large-10m': ['By message size', 'চিঠির আকার অনুযায়ী'],
  spam: ['In the Spam folder', 'স্প্যাম ফোল্ডারে থাকা চিঠি'],
} as const
const bnPhases: Record<string, string> = {
  'Listing matches': 'তালিকা তৈরি হচ্ছে', 'Checking labels and senders': 'লেবেল ও প্রেরক যাচাই হচ্ছে',
  'Rechecking and moving': 'আবার যাচাই করে সরানো হচ্ছে', 'Checking and undoing': 'যাচাই করে ফেরানো হচ্ছে',
  'Waiting to retry a metadata request': 'আবার তথ্য চাওয়ার জন্য অপেক্ষা চলছে',
}
const detailsOf = (err: unknown) => err instanceof Error ? err.message : 'The request did not finish.'

function readDesk(account: MailAccount) {
  let history: MailHistory[] = [], senders: ReturnType<typeof getProtectedSenderRules> = [], historyError = '', rulesError = ''
  try { history = getGmailHistory(account) } catch (err) { historyError = detailsOf(err) }
  try { senders = getProtectedSenderRules(account) } catch (err) { rulesError = detailsOf(err) }
  return { history, senders, historyError, rulesError, writeDisabled: mailWriteDisabled() }
}

export default function TriagePanel(props: Props) {
  // A new mailbox or set of IDs gets a fresh desk, even before effects have a chance to run.
  return <Desk key={JSON.stringify([props.account.id, props.account.email, props.selection ?? null, props.initialPreset])} {...props} />
}

function Desk({ account: owner, selection, listedMessage, bn, onRefresh, onBack, initialPreset, reviewOnEntry, fromCommand }: Props) {
  const [account] = useState<MailAccount>(() => Object.freeze({ id: owner.id, email: owner.email }))
  const uid = useId(), t = (en: string, bengali: string) => bn ? bengali : en
  const n = (value: number) => value.toLocaleString(bn ? 'bn-BD' : 'en-US')
  const manual = selection !== undefined, selectedCount = new Set(selection).size, single = selectedCount === 1
  const [preset, setPreset] = useState<typeof GMAIL_PRESETS[number]['id']>(initialPreset || GMAIL_PRESETS[0].id)
  const [desk, setDesk] = useState<ReturnType<typeof readDesk> | null>(null), [closed, setClosed] = useState(false)
  const [preview, setPreview] = useState<GmailPreview | null>(null), [pending, setPending] = useState<Confirmation | null>(null)
  const [address, setAddress] = useState(''), [error, setError] = useState<string | GmailRecoveryLabelError>(''), [notice, setNotice] = useState<Notice | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [busy, setBusy] = useState<Task['kind'] | null>(null), [stopping, setStopping] = useState(false)
  const [progress, setProgress] = useState<MailProgress | null>(null)
  const session = useRef<AbortSignal | null>(null), running = useRef<AbortController | null>(null)
  const reviewHeading = useRef<HTMLHeadingElement>(null), confirmHeading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const entryReviewed = useRef(false)

  useEffect(() => {
    let lease: AbortSignal
    try { lease = gmailAuth.signalFor(account) } catch { setClosed(true); return }
    session.current = lease
    function close() {
      running.current?.abort(); running.current = null; session.current = null
      setClosed(true); setDesk(null); setPending(null); setPreview(null); setBusy(null); setNotice(null); setError(''); setAddress('')
    }
    function changed(event: StorageEvent) {
      if (lease.aborted || !isGmailDeskKey(account, event.key)) return
      running.current?.abort(); setPending(null); setPreview(null); setNotice('invalidated'); setDesk(readDesk(account))
    }
    setClosed(false); setDesk(readDesk(account))
    lease.addEventListener('abort', close, { once: true }); window.addEventListener('storage', changed)
    if (lease.aborted) close()
    return () => {
      lease.removeEventListener('abort', close); window.removeEventListener('storage', changed)
      running.current?.abort(); running.current = null; session.current = null
    }
  }, [account])

  useEffect(() => { if (preview) reviewHeading.current?.focus() }, [preview])
  useEffect(() => {
    if (pending) confirmHeading.current?.focus()
    else if (trigger.current) { trigger.current.focus(); trigger.current = null }
  }, [pending])

  const perform = useCallback(async (task: Task) => {
    const lease = session.current
    if (!lease || lease.aborted || running.current) return
    const controller = new AbortController(), signal = controller.signal
    const attached = () => running.current === controller && session.current === lease && !lease.aborted
    const job = { signal, onProgress: (p: MailProgress) => { if (attached() && !signal.aborted) setProgress(p) } }
    const changesMail = task.kind === 'move' || task.kind === 'retry' || task.kind === 'undo'
    running.current = controller
    setBusy(task.kind); setStopping(false); setPending(null); setError(''); setNotice(null); setProgress(null); setPreview(null)
    try {
      if (task.kind === 'review') {
        const reviewed = selection !== undefined ? await previewGmailSelection(account, selection, job) : await previewGmail(account, preset, job)
        if (attached() && !signal.aborted) setPreview(reviewed)
      } else if (task.kind === 'protect') {
        await setProtectedSender(account, task.sender, task.value, job)
        if (attached() && !signal.aborted) { setAddress(''); setNotice(task.value ? 'protected' : 'unprotected') }
      } else {
        if (task.kind === 'move') { setAttemptId(task.preview.id); await trashGmailMatches(task.preview, job) }
        else await continueGmailOperation(account, task.item.id, task.kind, job)
        if (attached() && !signal.aborted) setNotice('finished')
      }
    } catch (err) {
      if (attached() && !signal.aborted) setError(err instanceof GmailRecoveryLabelError ? err : detailsOf(err))
    } finally {
      if (attached()) {
        running.current = null; setBusy(null); setStopping(false); setProgress(null); setDesk(readDesk(account))
        if (signal.aborted) setNotice(changesMail ? 'stopped-write' : 'stopped')
        if (changesMail) onRefresh() // A dispatched batch can commit even if its reply was lost.
      }
    }
  }, [account, onRefresh, preset, selection])

  // Entering from an explicit Review button requests metadata, never a Gmail write.
  useEffect(() => {
    if (!reviewOnEntry || entryReviewed.current || !desk || closed || desk.rulesError || (manual && (!selectedCount || selectedCount > GMAIL_REVIEW_LIMIT))) return
    entryReviewed.current = true
    void perform({kind:'review'})
  }, [reviewOnEntry, desk, closed, manual, selectedCount, perform])

  function confirm(action: Confirmation, button: HTMLButtonElement) {
    if (!session.current || session.current.aborted || running.current) return
    trigger.current = button; setPending(action); setError(''); setNotice(null)
  }
  const blocked = !desk || closed || !!busy || !!pending
  const cannotWrite = blocked || !!desk?.historyError || !!desk?.writeDisabled
  const cannotMove = cannotWrite || !!desk?.rulesError
  const oversize = manual && selectedCount > GMAIL_REVIEW_LIMIT
  const chosen = GMAIL_PRESETS.find(p => p.id === preset)!
  const showSource = !manual || (!preview && !busy && !desk?.history.some(item => item.id === attemptId)
    && (!reviewOnEntry || !!error || !!notice || oversize || !selectedCount || !!desk?.rulesError))
  const sample = single ? preview?.samples[0] : undefined
  // The list heading identifies an excluded message for display only. Only preview.entries authorize a move.
  const listed = single && listedMessage?.id === selection?.[0] ? listedMessage : undefined
  const displaySubject = (subject: string) => subjectLine(subject === '(no subject)' ? '' : subject, bn)
  const exclusions = t('Starred, important, sent, draft and trashed mail is excluded, as are protected or unverified senders.', 'তারকাচিহ্নিত, গুরুত্বপূর্ণ, পাঠানো, খসড়া ও ট্র্যাশের চিঠি বাদ যায়। সুরক্ষিত বা অজানা প্রেরকের চিঠিও বাদ যায়।')
  const moveLabel = t('Confirm move to Trash', 'ট্র্যাশে সরানো নিশ্চিত করুন')
  const noticeText = notice && {
    stopped: t('Stopped. No mail was moved.', 'থামানো হয়েছে। কোনো চিঠি সরানো হয়নি।'),
    'stopped-write': t('Stopped. A request already sent may have taken effect. Check the recovery ledger below.', 'থামানো হয়েছে। আগে পাঠানো অনুরোধ কার্যকর হয়ে থাকতে পারে। নিচের পুনরুদ্ধার খাতা দেখুন।'),
    protected: t('Sender protected. Start a new review to use the updated list.', 'প্রেরক সুরক্ষিত। নতুন তালিকা দিয়ে আবার যাচাই করুন।'),
    unprotected: t('Protection removed. No messages were moved.', 'সুরক্ষা সরানো হয়েছে। কোনো চিঠি সরানো হয়নি।'),
    finished: t('Operation checked. The recovery ledger shows verified and unverified counts.', 'যাচাই শেষ। পুনরুদ্ধার খাতায় নিশ্চিত ও অনিশ্চিত ফল আলাদা করে দেখানো আছে।'),
    invalidated: t('The device record changed in another tab. Review again before moving mail.', 'অন্য ট্যাবে রেকর্ড বদলেছে। চিঠি সরানোর আগে আবার যাচাই করুন।'),
  }[notice]
  const confirmTitle = !pending ? '' : pending.kind === 'move'
    ? t(`Move up to ${n(pending.preview.entries.length)} reviewed messages to Trash?`, `যাচাই করা সর্বোচ্চ ${n(pending.preview.entries.length)}টি চিঠি ট্র্যাশে সরাবেন?`)
    : pending.kind === 'retry'
      ? t(`Recheck up to ${n(pending.item.ready + pending.item.uncertain)} remaining messages?`, `বাকি সর্বোচ্চ ${n(pending.item.ready + pending.item.uncertain)}টি চিঠি আবার যাচাই করবেন?`)
      : t(`Undo this ${n(pending.item.total)}-message cleanup?`, `${n(pending.item.total)}টি চিঠির এই কাজটি ফেরাবেন?`)
  const actionLabel = !pending ? '' : pending.kind === 'move' ? moveLabel
    : pending.kind === 'retry' ? t('Confirm retry', 'আবার চেষ্টা নিশ্চিত করুন') : t('Confirm Undo', 'ফেরানো নিশ্চিত করুন')
  const commandStatus = closed ? t('Mailbox session ended.', 'মেইলবক্সের সেশন শেষ হয়েছে।')
    : stopping ? t('Stopping after the current request.', 'চলতি অনুরোধের পরে থামবে।')
    : busy === 'review' ? t('Checking Spam. No mail is moving.', 'Spam যাচাই হচ্ছে। কোনো চিঠি সরানো হচ্ছে না।')
    : busy === 'move' || busy === 'retry' ? t('Moving reviewed mail to Trash…', 'যাচাই করা চিঠি ট্র্যাশে সরানো হচ্ছে…')
    : busy === 'undo' ? t('Checking and restoring mail…', 'চিঠি যাচাই করে ফেরানো হচ্ছে…')
    : busy ? t('Updating mailbox protections…', 'মেইলবক্সের সুরক্ষা আপডেট হচ্ছে…')
    : error ? t('The request stopped. Check the details below.', 'কাজ থেমেছে। নিচের বিস্তারিত দেখুন।')
    : notice === 'finished' ? t('Result ready. See the recovery ledger.', 'ফলাফল প্রস্তুত। পুনরুদ্ধার খাতা দেখুন।')
    : notice === 'stopped-write' ? t('Stopped. Check the recovery ledger.', 'থামানো হয়েছে। পুনরুদ্ধার খাতা দেখুন।')
    : pending || preview?.entries.length ? t('Ready for review. Confirm before moving mail.', 'যাচাই প্রস্তুত। চিঠি সরানোর আগে নিশ্চিত করুন।')
    : preview ? t('No eligible Spam to move.', 'সরানোর মতো যোগ্য Spam নেই।')
    : notice ? t('Start a fresh Spam review to continue.', 'চালাতে Spam নতুন করে যাচাই করুন।')
    : t('Preparing Spam review…', 'Spam যাচাইয়ের জন্য প্রস্তুত হচ্ছে…')

  return <section className="triage-desk" aria-labelledby={`${uid}-title`} lang={bn ? 'bn' : 'en'}>
    <header className="td-header">
      <button type="button" className="td-back" onClick={() => { running.current?.abort(); onBack() }}><ArrowLeft size={16} aria-hidden />{t('Back to mailbox', 'ডাকবাক্সে ফিরুন')}</button>
      <div className="td-mast"><div><p className="td-eyebrow">{t('Postroom / Mail care', 'ডাকঘর / চিঠির যত্ন')}</p>
        <h2 id={`${uid}-title`}>{t('Cleaning desk', 'চিঠি বাছাই ডেস্ক')}</h2></div><span className="td-stamp" aria-hidden><Stamp size={29} strokeWidth={1.5} /></span></div>
      {!closed && <p className="td-account"><Inbox aria-hidden size={16} /><bdi dir="ltr">{account.email}</bdi></p>}
    </header>
    {fromCommand && preset === 'spam' && <section className="td-note td-command-progress" data-working={!!busy}
      aria-label={t('Spam command progress', 'Spam কমান্ডের অগ্রগতি')}>
      <p className="td-eyebrow">{t('From Command', 'কমান্ড থেকে')}</p><strong>{commandStatus}</strong>
    </section>}

    {closed ? <p className="td-note" role="status">{t('This mailbox session ended. Reopen the desk from the active mailbox. Saved Undo history stays on this device.', 'এই ডাকবাক্সের সেশন শেষ। সক্রিয় ডাকবাক্স থেকে ডেস্কটি আবার খুলুন। ফেরানোর খাতা এই ডিভাইসেই থাকবে।')}</p> : <>
      {pending && <section className={`td-confirm ${pending.kind === 'undo' ? 'td-restore' : ''}`} aria-labelledby={`${uid}-confirm`}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setPending(null) } }}>
        <p className="td-eyebrow">{t('Confirmation / Mailbox', 'নিশ্চিতকরণ / ডাকবাক্স')}</p><strong className="td-mailbox" dir="ltr">{account.email}</strong>
        <h3 id={`${uid}-confirm`} ref={confirmHeading} tabIndex={-1}>{confirmTitle}</h3>
        <p>{pending.kind === 'undo' ? t(`Only mail still in Trash with this recovery label can be restored. ${n(pending.item.ready)} not-yet-sent IDs will be stopped.`, `শুধু ট্র্যাশে এই পুনরুদ্ধার লেবেলসহ থাকা চিঠি ফেরানো যাবে। এখনও না পাঠানো ${n(pending.item.ready)}টি আইডির কাজ থামবে।`)
          : t('Changed or protected mail is skipped. No new IDs are added. Gmail normally empties Trash after 30 days.', 'বদলে যাওয়া বা সুরক্ষিত চিঠি বাদ যাবে। নতুন চিঠি যোগ হবে না। Gmail সাধারণত ৩০ দিন পরে ট্র্যাশ খালি করে।')}</p>
        <div className="td-actions"><button type="button" className="td-button" data-back-dismiss onClick={() => setPending(null)}>{t('Cancel', 'বাতিল')}</button>
          <button type="button" className={`td-button ${pending.kind === 'undo' ? 'td-primary' : 'td-danger'}`} onClick={() => void perform(pending)}>{actionLabel}</button></div>
      </section>}

      {busy && <section className="td-note td-job" aria-label={t('Current operation', 'চলতি কাজ')}>
        <p role="status">{stopping ? t('Stopping after the current request...', 'চলতি অনুরোধের পর থামবে...') : progress
          ? `${bn ? bnPhases[progress.phase] || progress.phase : progress.phase}${progress.total ? `: ${n(progress.done)} / ${n(progress.total)}` : progress.done ? `: ${n(progress.done)}` : ''}`
          : t('Working on this mailbox...', 'এই ডাকবাক্সের কাজ চলছে...')}</p>
        {!!progress?.total && <progress value={progress.done} max={progress.total} aria-label={t('Checked messages', 'যাচাই করা চিঠি')} />}
        <button type="button" className="td-button" disabled={stopping} onClick={() => { running.current?.abort(); setStopping(true) }}>{t('Stop', 'থামান')}</button>
      </section>}
      {noticeText && <p role="status" className="td-note">{noticeText}</p>}
      {error && <div role="alert" className="td-note td-warning">{typeof error === 'string' ? t('Request stopped: ', 'অনুরোধ থেমেছে: ') + error
        : <>{t(error.message, error.messageBn)} <a className="td-ledger-link" href={`#${uid}-ledger`}>{t('Go to recovery ledger', 'পুনরুদ্ধার খাতায় যান')}</a></>}</div>}
      {desk?.writeDisabled && <p role="status" className="td-note">{bn ? 'শুধু যাচাই করা যাবে। এই ব্রাউজারে নিরাপদ লক বা ফেরানোর রেকর্ডের জন্য স্টোরেজ নেই।' : desk.writeDisabled}</p>}
      {(desk?.historyError || desk?.rulesError) && <p role="alert" className="td-note td-warning">{t('Cannot verify device history or sender protection. No cleanup can start. ', 'ইতিহাস বা প্রেরকের সুরক্ষা যাচাই করা যায়নি। নতুন করে চিঠি সরানো যাবে না। ')}{desk.historyError || desk.rulesError}</p>}

      <div className="td-layout">{(showSource || preview) && <div className="td-column">
        {showSource && <section className="td-sheet">
          <p className="td-eyebrow">{t('01 / Source', '০১ / উৎস')}</p>
          <h3>{manual ? t('Selected messages', 'বাছাই করা চিঠি') : t('Choose a preset', 'একটি তালিকা বাছুন')}</h3>
          {manual ? <div className="td-selection"><ListChecks aria-hidden size={23} /><div><strong>{t(`${n(selectedCount)} selected`, `${n(selectedCount)}টি বাছাই করা`)}</strong>
            <p>{t('Only these message IDs will be checked. No mailbox search.', 'শুধু এই চিঠিগুলির আইডি যাচাই হবে। ডাকবাক্সে নতুন করে খোঁজা হবে না।')}</p></div></div>
            : <><fieldset className="td-choices" disabled={blocked} aria-label={t('Cleanup presets', 'বাছাইয়ের তালিকা')}>{GMAIL_PRESETS.map(p => <label className={`td-choice ${preset === p.id ? 'is-chosen' : ''}`} key={p.id}>
              <input type="radio" name={`${uid}-preset`} checked={preset === p.id} onChange={() => { setPreset(p.id); setPreview(null); setNotice(null); setError('') }} />
              <span>{bn ? bnTitles[p.id] : p.title}<small>{presetHints[p.id][bn ? 1 : 0]}</small></span></label>)}</fieldset>
              <p className="td-query">{t('Gmail search', 'Gmail অনুসন্ধান')} <code dir="ltr">{chosen.query}</code></p></>}
          <p>{exclusions}</p>
          <p className="td-limits">{t(`Review limit: ${n(GMAIL_REVIEW_LIMIT)} IDs. Move limit: ${n(GMAIL_BATCH_SIZE)} per batch.`, `একবারে সর্বোচ্চ ${n(GMAIL_REVIEW_LIMIT)}টি আইডি যাচাই হয়। প্রতি ধাপে সর্বোচ্চ ${n(GMAIL_BATCH_SIZE)}টি চিঠি সরানো হয়।`)}</p>
          {oversize && <p role="alert">{t('Return to the mailbox and select fewer messages. Nothing will be trimmed or moved automatically.', 'ডাকবাক্সে ফিরে কম চিঠি বাছুন। আপনা থেকে তালিকা ছোট করা বা চিঠি সরানো হবে না।')}</p>}
          <button type="button" className="td-button td-primary" disabled={blocked || !!desk?.rulesError || (manual && !selectedCount) || oversize} onClick={() => void perform({ kind: 'review' })}>
            {manual ? t('Review selected messages', 'বাছাই করা চিঠি যাচাই করুন') : t('Review preset', 'তালিকা যাচাই করুন')}<ArrowRight aria-hidden size={16} /></button>
        </section>}

        {preview && <section className="td-sheet td-review" aria-labelledby={`${uid}-review`} onKeyDown={event => {
          if (manual && !blocked && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack() }
        }}>
          <p className="td-eyebrow">{manual ? t('Selected mail / Review', 'বাছাই করা চিঠি / যাচাই') : t('02 / Review', '০২ / যাচাই')}</p>
          <h3 id={`${uid}-review`} ref={reviewHeading} tabIndex={-1}>{!manual ? t('Review results', 'যাচাইয়ের ফল') : single
            ? t('Review this message for Trash', 'এই চিঠি ট্র্যাশে সরানোর আগে যাচাই করুন')
            : t(`Review ${n(selectedCount)} messages for Trash`, `${n(selectedCount)}টি চিঠি ট্র্যাশে সরানোর আগে যাচাই করুন`)}</h3>
          <p className="td-mailbox">{t('Active mailbox: ', 'সক্রিয় ডাকবাক্স: ')}<bdi dir="ltr">{preview.account.email}</bdi></p>
          {single && (sample || listed) && <dl className="td-letter">
            <dt>{t('Subject', 'বিষয়')}</dt><dd dir="auto">{displaySubject(sample?.subject ?? listed?.subject ?? '')}</dd>
            <dt>{t('From', 'প্রেরক')}</dt><dd dir="auto">{sample?.sender || listed?.from || t('Unverified sender', 'প্রেরক যাচাই করা যায়নি')}</dd>
          </dl>}
          {!single && <dl className="td-totals">{[[t('Checked', 'যাচাই করা'), preview.scanned], [t('Eligible', 'সরানো যাবে'), preview.entries.length], [t('Excluded', 'বাদ'), preview.scanned - preview.entries.length]].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{n(Number(count))}</dd></div>)}</dl>}
          {preview.limited && <p className="td-warning">{t(`Only the first ${n(GMAIL_REVIEW_LIMIT)} listed IDs were checked. Later matches are not included.`, `তালিকার প্রথম ${n(GMAIL_REVIEW_LIMIT)}টি আইডি যাচাই হয়েছে। পরের ফল এতে নেই।`)}</p>}
          {!single && preview.samples.length > 0 && <><h4>{t(`Sample of eligible mail (${n(preview.samples.length)})`, `সরানো যাবে এমন চিঠির নমুনা (${n(preview.samples.length)})`)}</h4><ul className="td-samples">{preview.samples.map(sample => <li key={sample.id}>
            <strong dir="auto">{displaySubject(sample.subject)}</strong><bdi dir="ltr">{sample.sender}</bdi></li>)}</ul></>}
          {manual && preview.scanned > preview.entries.length && <p>{exclusions}</p>}
          <p>{preview.entries.length ? manual ? t('Nothing has moved. Only eligible messages from this review will be rechecked. Gmail normally empties Trash after 30 days.', 'এখনও কোনো চিঠি সরানো হয়নি। শুধু এই যাচাইয়ে সরানোর যোগ্য চিঠিগুলোই আবার পরীক্ষা করা হবে। Gmail সাধারণত ৩০ দিন পর ট্র্যাশ খালি করে।')
            : t('Only these eligible IDs are rechecked. Later edits are skipped; Gmail cannot guard against edits made at the same instant.', 'শুধু এই যোগ্য আইডি আবার যাচাই হবে। বদলে যাওয়া চিঠি বাদ যায়; একেবারে একই মুহূর্তে বদল হলে Gmail তা ঠেকাতে পারে না।')
            : t('Nothing in this review can be moved. Your mailbox has not changed.', 'এই তালিকার কোনো চিঠি সরানো যাবে না। ডাকবাক্স বদলায়নি।')}</p>
          {manual ? <div className="td-actions"><button type="button" className="td-button" data-back-dismiss disabled={blocked} onClick={onBack}>{t('Cancel', 'বাতিল')}</button>
            <button type="button" className="td-button td-danger" disabled={cannotMove || !preview.entries.length} onClick={() => void perform({ kind: 'move', preview })}><Trash2 size={16} aria-hidden />{moveLabel}</button></div>
            : <button type="button" className="td-button td-danger-outline" disabled={cannotMove || !preview.entries.length} onClick={e => confirm({ kind: 'move', preview }, e.currentTarget)}><Trash2 size={16} aria-hidden />{t('Move to Trash', 'ট্র্যাশে সরান')}</button>}
        </section>}
      </div>}

      <div className="td-column">
        <details className="td-sheet td-rules"><summary><ShieldCheck size={19} aria-hidden /><span>{t('Protected senders', 'সুরক্ষিত প্রেরক')}</span><span className="td-count">{desk && !desk.rulesError ? n(desk.senders.length) : '...'}</span></summary>
          <p>{t('Protect an exact From address on this device. Changing this list clears the review.', 'এই ডিভাইসে প্রেরকের নির্দিষ্ট ইমেল ঠিকানা সুরক্ষিত রাখুন। তালিকা বদলালে আবার যাচাই করতে হবে।')}</p>
          <form className="td-address" onSubmit={event => { event.preventDefault(); if (!cannotMove) void perform({ kind: 'protect', sender: address, value: true }) }}>
            <label htmlFor={`${uid}-sender`}>{t('Sender email address', 'প্রেরকের ইমেল ঠিকানা')}</label>
            <input id={`${uid}-sender`} type="email" required autoCapitalize="none" autoComplete="off" spellCheck={false} dir="ltr" placeholder="sender@example.com" disabled={cannotMove} value={address} onChange={e => setAddress(e.target.value)} />
            <button className="td-button" disabled={cannotMove || !address.trim()}>{t('Protect', 'সুরক্ষিত করুন')}</button></form>
          {!!desk?.senders.length && <ul className="td-senders">{desk.senders.map(rule => <li key={rule.address}><bdi dir="ltr">{rule.address}</bdi>{rule.deviceWide
            ? <span className="td-count">{t('Device-wide rule', 'পুরো ডিভাইসের নিয়ম')}</span>
            : <button type="button" className="td-button" disabled={cannotMove} aria-label={t(`Remove protection for ${rule.address}`, `${rule.address} ঠিকানার সুরক্ষা সরান`)} onClick={() => void perform({ kind: 'protect', sender: rule.address, value: false })}>{t('Remove', 'সরান')}</button>}</li>)}</ul>}
        </details>

        <section className="td-sheet td-ledger"><p className="td-eyebrow"><BookOpen size={16} aria-hidden />{t('Device record', 'ডিভাইসের রেকর্ড')}</p><h3 id={`${uid}-ledger`} tabIndex={-1}>{t('Recovery ledger', 'পুনরুদ্ধার খাতা')}</h3>
          <p>{t('Undo needs both this device record and the hidden recovery label in Gmail. Reconnect this mailbox after disconnecting. Clearing site data or removing the label can prevent Undo.', 'ফেরাতে এই ডিভাইসের রেকর্ড ও Gmail-এর গোপন পুনরুদ্ধার লেবেল দুটোই লাগে। সংযোগ ছিন্ন করলে একই ডাকবাক্স আবার যুক্ত করুন। সাইটের ডেটা বা লেবেল মুছলে ফেরানো নাও যেতে পারে।')}</p>
          {desk && !desk.historyError && !desk.history.length && <p className="td-empty">{t('No saved cleanups for this mailbox.', 'এই ডাকবাক্সে এখনও কোনো বাছাইয়ের রেকর্ড নেই।')}</p>}
          {desk?.history.map(item => <article className="td-entry" key={item.id}>
            <h4>{bn ? bnTitles[item.presetId] : item.title}</h4><time dateTime={new Date(item.created).toISOString()}>{new Date(item.created).toLocaleString(bn ? 'bn-BD' : 'en-US')}</time>
            <p><strong>{t(`${n(item.total)} reviewed`, `${n(item.total)}টি যাচাই করা`)}</strong>{t(`: ${n(item.moved)} moved, ${n(item.restored)} restored, ${n(item.ready)} not yet sent, ${n(item.skipped)} skipped, ${n(item.changed)} changed or missing.`, `: ${n(item.moved)}টি সরানো, ${n(item.restored)}টি ফেরানো, ${n(item.ready)}টি এখনও পাঠানো হয়নি, ${n(item.skipped)}টি বাদ, ${n(item.changed)}টি বদলেছে বা পাওয়া যায়নি।`)}</p>
            {item.canRetry && item.ready === item.total && <p>{t('No move was sent. Choose Retry remaining to recheck these messages, or Stop remaining to leave them alone.', 'চিঠি সরানোর কোনো অনুরোধ পাঠানো হয়নি। আবার চেষ্টা করতে “বাকি চিঠি আবার যাচাই”, আর চিঠি যেমন আছে তেমন রাখতে “বাকি কাজ থামান” বাছুন।')}</p>}
            {item.uncertain > 0 && <p className="td-warning">{t(`${n(item.uncertain)} unverified. A sent request may already have taken effect.`, `${n(item.uncertain)}টির ফল অনিশ্চিত। পাঠানো অনুরোধ ইতিমধ্যেই কার্যকর হয়ে থাকতে পারে।`)}</p>}
            <div className="td-actions">{item.canRetry && <button type="button" className="td-button" disabled={cannotMove} onClick={e => confirm({ kind: 'retry', item }, e.currentTarget)}>{t('Retry remaining', 'বাকি চিঠি আবার যাচাই')}</button>}
              {(item.canUndo || item.canRetry) && <button type="button" className="td-button" disabled={cannotWrite} onClick={e => confirm({ kind: 'undo', item }, e.currentTarget)}><Undo2 size={15} aria-hidden />{item.canUndo ? t('Undo / check', 'ফেরান / যাচাই') : t('Stop remaining', 'বাকি কাজ থামান')}</button>}</div>
          </article>)}
          <p className="td-footnote">{t('The ledger saves the mailbox identity, message IDs, label state and operation details, not subjects or bodies. An empty recovery label may remain in Gmail.', 'খাতায় ডাকবাক্সের পরিচয়, চিঠির আইডি, লেবেলের অবস্থা ও কাজের হিসাব থাকে; বিষয় বা চিঠির লেখা থাকে না। Gmail-এ খালি পুনরুদ্ধার লেবেল থেকে যেতে পারে।')}</p>
        </section>
      </div></div>
    </>}
  </section>
}
