'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, Check, Inbox, Pencil, RefreshCw } from 'lucide-react'
import { offsetDay, todayISO } from '@/lib/utils/helpers'
import PostDialog from '../PostDialog'
import { jobStages, type JobCard, type JobEdit, type JobReason, type JobStage } from './types'
import './jobs.css'

type Props = {
  email: string; bn: boolean; enabled: boolean; cards: JobCard[]; lastSync: number | null; busy: boolean; progress: number; error: string
  onEnable: () => void; onDisable: () => void; onSync: () => void; onCancel: () => void; onOpen: (card: JobCard, messageId?: string) => void
  onEdit: (card: JobCard, edit: JobEdit) => void; onRemind: (card: JobCard, title: string, keepLink: boolean) => string
}
type Filter = 'all' | 'waiting' | 'review'
const stageNames: Record<JobStage, [string, string]> = {
  applied: ['Applied', 'আবেদন করা হয়েছে'], acknowledged: ['Application received', 'আবেদন পৌঁছেছে'],
  interview: ['Interview', 'সাক্ষাৎকার'], offer: ['Offer', 'চাকরির প্রস্তাব'], rejected: ['Rejected', 'আবেদন প্রত্যাখ্যাত'],
}
const reasons: Record<JobReason, [string, string]> = {
  'sent-application': ['A sent message indicates you applied for a role.', 'আপনার পাঠানো চিঠিতে একটি পদে আবেদনের কথা আছে।'],
  receipt: ['The sender acknowledged receiving an application. This does not mean you were hired.', 'প্রেরক আবেদন পাওয়ার কথা জানিয়েছেন। এর মানে এই নয় যে আপনার চাকরি হয়েছে।'],
  interview: ['The message refers to an interview for this application.', 'চিঠিতে এই আবেদনের সাক্ষাৎকারের কথা আছে।'],
  offer: ['The message refers to a job offer, not whether it was accepted.', 'চিঠিতে চাকরির প্রস্তাবের কথা আছে। প্রস্তাবটি গৃহীত হয়েছে কি না তা বোঝায় না।'],
  rejection: ['The message indicates the application was unsuccessful.', 'চিঠিতে জানানো হয়েছে যে এই পদের জন্য আপনাকে বেছে নেওয়া হয়নি।'],
  recruiter: ['A recruiter got in touch. That alone is not evidence that you applied.', 'একজন নিয়োগকারী যোগাযোগ করেছেন। শুধু এটুকু থেকে বোঝা যায় না আপনি আবেদন করেছেন কি না।'],
  possible: ['The message mentions a possible application. Check the source before confirming.', 'চিঠিটি কোনো আবেদন নিয়ে হতে পারে। নিশ্চিত করার আগে মূল চিঠি দেখুন।'],
  thread: ['The message belongs to a tracked conversation; it does not establish a new stage.', 'চিঠিটি তালিকায় থাকা একটি কথোপকথনের অংশ। এটি নতুন কোনো ধাপের প্রমাণ নয়।'],
  manual: ['You added or corrected this record on this device.', 'আপনি এই ডিভাইসে আবেদনটি যোগ করেছেন বা এর তথ্য সংশোধন করেছেন।'],
}
const dateFormats = ['en-GB', 'bn-BD'].map(locale => ({
  day: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }),
  instant: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
}))
function JobDate({ stamp, bn, full, empty }: { stamp: number | null; bn: boolean; full?: boolean; empty?: string }) {
  const date = stamp === null ? null : new Date(stamp)
  if (!date || !Number.isFinite(date.getTime())) return <>{empty ?? (bn ? 'রেকর্ড নেই' : 'Not recorded')}</>
  return <time dateTime={date.toISOString()}>{dateFormats[bn ? 1 : 0][full ? 'instant' : 'day'].format(date)}</time>
}
function subscribeConnection(change: () => void) {
  window.addEventListener('online', change); window.addEventListener('offline', change)
  return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change) }
}
const isOffline = () => navigator.onLine === false
const serverOffline = () => false
const waiting = (card: Pick<JobCard, 'review' | 'stage'>) => !card.review && (card.stage === 'applied' || card.stage === 'acknowledged')
const localError = (err: unknown, bn: boolean) => (err instanceof Error ? err.message : typeof err === 'string' ? err : '') ||
  (bn ? 'এই পরিবর্তনটি ডিভাইসে সংরক্ষণ করা যায়নি।' : 'Could not save this change on this device.')

export default function JobsPanel(props: Props) {
  // Even before effects run, drafts, task links and confirmations belong to only one mailbox.
  return <AccountPanel key={JSON.stringify([props.email, props.enabled])} {...props} />
}

function AccountPanel({ email, bn, enabled, cards, lastSync, busy, progress, error, onEnable, onDisable, onSync, onCancel, onEdit, onOpen, onRemind }: Props) {
  const uid = useId(), offline = useSyncExternalStore(subscribeConnection, isOffline, serverOffline)
  const [selected, setFilter] = useState<Filter>('all'), [erasing, setErasing] = useState(false)
  const [notice, setNotice] = useState<{ action?: JobEdit['decision']; moved: boolean } | null>(null)
  const activeFilter = useRef<HTMLButtonElement>(null), title = useRef<HTMLHeadingElement>(null)
  const hasList = enabled || cards.length > 0, filter = hasList ? selected : 'all'
  const filters = [
    { id: 'all', label: bn ? 'সব' : 'All', cards },
    { id: 'waiting', label: bn ? 'উত্তরের অপেক্ষায়' : 'Waiting for reply', cards: cards.filter(waiting) },
    { id: 'review', label: bn ? 'যাচাই বাকি' : 'Needs review', cards: cards.filter(card => card.review) },
  ] as const
  const visible = filters.find(f => f.id === filter)!.cards, n = (v: number) => v.toLocaleString(bn ? 'bn-BD' : 'en-GB')
  useEffect(() => { if (notice?.moved) (activeFilter.current ?? title.current)?.focus() }, [notice])

  function edit(card: JobCard, patch: JobEdit) {
    onEdit(card, patch)
    const moved = patch.decision === 'dismiss' || (patch.decision === 'track' && filter === 'review') || (filter === 'waiting' && !waiting({ ...card, ...patch }))
    setNotice({ action: patch.decision, moved })
  }
  const eraseAction = enabled ? (bn ? 'বন্ধ করে তথ্য মুছুন' : 'Disable and erase') : (bn ? 'তথ্য মুছে ফেলা নিশ্চিত করুন' : 'Confirm erase')
  return <section className="jobs-panel" aria-labelledby={`${uid}-heading`} lang={bn ? 'bn' : 'en'}>
    <header className="jobs-mast"><div>
      <p className="post-eyebrow">{bn ? 'ডাকঘর / ডিভাইসের খাতা' : 'Postroom / Device record'}</p>
      <h2 id={`${uid}-heading`} tabIndex={-1} ref={title}>{bn ? 'চাকরির আবেদন' : 'Job Applications'}</h2>
      <p className="jobs-account"><Inbox size={15} aria-hidden="true" /><bdi dir="ltr">{email}</bdi></p>
    </div><span className="jobs-seal" aria-hidden="true"><BriefcaseBusiness size={26} strokeWidth={1.5} /></span></header>

    <div className={enabled ? 'jobs-control' : 'jobs-control jobs-consent'}>
      <div className="jobs-control-copy"><strong>{enabled ? (bn ? 'স্বয়ংক্রিয় ট্র্যাকিং চালু' : 'Automatic tracking is on') : (bn ? 'স্বয়ংক্রিয় ট্র্যাকিং বন্ধ' : 'Automatic tracking is off')}</strong>
        {!enabled && <p>{bn ? 'চালু করলে ডাকঘর শুধু এই মেইলবক্সে গত ৯০ দিনের পাঠানো ও পাওয়া চিঠির শিরোনাম, প্রেরক, প্রাপক ও ছোট প্রিভিউ দেখে। পরে ডাকঘরে ফিরলে নতুন পরিবর্তন যাচাই হয়। ফল ও সংশোধন এই ডিভাইসেই থাকে। সিঙ্ক কোনো চিঠি পাঠায় না বা বদলায় না।'
          : 'Enable to check the last 90 days of sent and received mail in this mailbox using headers and short previews. Postroom checks for changes when you return. Matches and corrections stay on this device; syncing never sends or changes mail.'}</p>}
        <p className="jobs-last-sync">{bn ? 'শেষ সফল সিঙ্ক: ' : 'Last successful sync: '}<JobDate stamp={lastSync} bn={bn} full empty={bn ? 'এখনও হয়নি' : 'Not yet synced'} /></p>
      </div>
      <div className="post-tool-row">{busy ? <button type="button" className="post-btn" onClick={onCancel}>{bn ? 'সিঙ্ক বাতিল করুন' : 'Cancel sync'}</button>
        : <button type="button" className="post-btn post-btn--ink" disabled={offline} onClick={enabled ? onSync : onEnable}><RefreshCw size={16} aria-hidden="true" />{enabled ? (bn ? 'আবেদন সিঙ্ক করুন' : 'Sync applications') : (bn ? 'আবেদন ট্র্যাকিং চালু করুন' : 'Enable job tracking')}</button>}
        <button type="button" className="post-text-btn" aria-haspopup="dialog" onClick={() => setErasing(true)}>{enabled ? (bn ? 'ট্র্যাকিং বন্ধ করুন' : 'Disable tracking') : (bn ? 'ট্র্যাকিংয়ের তথ্য মুছুন' : 'Erase tracking data')}</button></div>
    </div>
    {offline && <p className="post-notice" role="status">{bn ? 'ইন্টারনেট সংযোগ নেই। সংরক্ষিত আবেদন দেখা ও সংশোধন করা যাবে। সিঙ্ক করতে বা মূল চিঠি খুলতে আবার সংযোগ দিন।' : 'You are offline. Saved applications can still be viewed and edited. Reconnect to sync or open source mail.'}</p>}
    {busy && <div className="jobs-working"><p role="status">{bn ? `আবেদন সিঙ্ক হচ্ছে। যাচাই করা চিঠি: ${n(progress)}` : `Syncing applications. Messages checked: ${n(progress)}`}</p><progress aria-label={bn ? 'সিঙ্কের অগ্রগতি' : 'Sync progress'} /></div>}
    {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
    {erasing && <PostDialog title={bn ? 'এই মেইলবক্সের আবেদনের খাতা মুছবেন?' : 'Erase this mailbox’s application tracker?'} caption={email} bn={bn} onClose={() => setErasing(false)}>
      <div className="post-dialog-pad jobs-dialog"><p>{bn ? 'এই ডিভাইসে শুধু এই মেইলবক্সের স্বয়ংক্রিয় ট্র্যাকিং বন্ধ হবে। হাতে যোগ করা আবেদনসহ সব আবেদনের তথ্য, সংশোধন ও বাদ দেওয়ার সিদ্ধান্ত মুছে যাবে। Gmail ও আগে সংরক্ষিত কাজ বদলাবে না।'
        : 'This turns off automatic tracking for this mailbox and erases its records on this device, including manually tracked applications, corrections and dismissals. Gmail and previously saved tasks are not changed.'}</p>
        <div className="post-tool-row"><button className="post-btn" type="button" onClick={() => setErasing(false)}>{bn ? 'বাতিল' : 'Cancel'}</button>
          <button className="post-btn post-btn--danger" type="button" onClick={() => { onDisable(); setErasing(false); setFilter('all'); setNotice(null) }}>{eraseAction}</button></div></div>
    </PostDialog>}

    {hasList && <div className="jobs-filters" role="group" aria-label={bn ? 'আবেদনের ছাঁকনি' : 'Application filters'}>
      {filters.map(f => <button key={f.id} type="button" ref={f.id === filter ? activeFilter : undefined} className="post-filter" aria-pressed={filter === f.id}
        onClick={() => { setFilter(f.id); setNotice(null) }}>{f.label}<span aria-hidden="true">{n(f.cards.length)}</span></button>)}
    </div>}
    {hasList && <p className="sr-only" role="status">{bn ? `${n(visible.length)}টি আবেদন দেখানো হচ্ছে।` : `Applications shown: ${n(visible.length)}`}</p>}
    {notice && <p className="post-notice" role="status">{notice.action === 'dismiss' ? (bn ? 'এই আবেদনটি তালিকা থেকে বাদ দেওয়া হয়েছে।' : 'Application dismissed from this tracker.')
      : notice.action === 'track' ? (bn ? 'আবেদনটি নিশ্চিত করা হয়েছে।' : 'Application confirmed.') : (bn ? 'সংশোধন এই ডিভাইসে সংরক্ষিত।' : 'Corrections saved on this device.')}</p>}
    {visible.length ? <ul className="jobs-files">{visible.map(card => <li key={card.id}><Application card={card} email={email} bn={bn} offline={offline} onEdit={edit} onOpen={onOpen} onRemind={onRemind} /></li>)}</ul>
      : <div className="jobs-empty"><h3>{filter === 'review' ? (bn ? 'যাচাই করার মতো আবেদন নেই' : 'No applications need review')
        : filter === 'waiting' ? (bn ? 'উত্তরের অপেক্ষায় কোনো আবেদন নেই' : 'No applications waiting for a reply') : (bn ? 'এখনও কোনো আবেদন সংরক্ষিত নেই' : 'No applications recorded yet')}</h3>
        <p>{filter === 'all' ? (bn ? 'নিজে একটি আবেদন যোগ করতে মূল চিঠিটি খুলুন। “আরও” থেকে সেটি চাকরির আবেদন হিসেবে রাখুন।'
          : 'To add one yourself, open a message and choose “Track as job application” under More actions.') : (bn ? 'বাকি আবেদন দেখতে “সব” বাছুন।' : 'Choose All to see the rest of this mailbox’s tracker.')}</p></div>}
  </section>
}

function Application({ card, email, bn, offline, onEdit, onOpen, onRemind }: Pick<Props, 'email' | 'bn' | 'onEdit' | 'onOpen' | 'onRemind'> & { card: JobCard; offline: boolean }) {
  const uid = useId(), lang = bn ? 1 : 0, source = !!(card.messageId || card.threadId)
  type Action = 'edit' | 'dismiss' | 'remind'
  const [dialog, setDialog] = useState<{ action: Action; card: JobCard } | null>(null), [error, setError] = useState(''), [task, setTask] = useState('')
  const [messagesOpen,setMessagesOpen] = useState(false), [shown,setShown] = useState(5)
  const taskLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => { if (task) taskLink.current?.focus() }, [task])
  // Keep the exact thread group the user opened for review, even if a sync changes the live card.
  function show(action: Action | null) { setError(''); setDialog(action ? { action, card } : null) }
  function save(patch: JobEdit) {
    try { onEdit(dialog?.card ?? card, patch); show(null) } catch (err) { setError(localError(err, bn)) }
  }
  const noCompany = bn ? 'প্রতিষ্ঠানের নাম উল্লেখ নেই' : 'Company not listed', noRole = bn ? 'পদের নাম উল্লেখ নেই' : 'Role not listed'
  const follow = bn ? '৫ দিন পরে ফলো-আপ' : 'Follow up in 5 days', edit = bn ? 'তথ্য সংশোধন করুন' : 'Edit details'
  return <article className={`jobs-file${card.review ? ' jobs-file--review' : ''}`} aria-labelledby={`${uid}-company ${uid}-role`}>
    <header className="jobs-file-head"><div><h3 id={`${uid}-company`} dir="auto">{card.company || noCompany}</h3><p id={`${uid}-role`} dir="auto">{card.role || noRole}</p></div>
      <div className="jobs-stamps">{card.review && <strong className="jobs-review-stamp">{bn ? 'যাচাই বাকি' : 'Needs review'}</strong>}
        <span className="jobs-stage">{card.stage ? stageNames[card.stage][lang] : (bn ? 'ধাপ জানা নেই' : 'Stage unknown')}</span></div></header>
    {card.reference && <p className="jobs-reference">{bn ? 'আবেদন নম্বর: ' : 'Reference: '}<bdi>{card.reference}</bdi></p>}
    <dl className="jobs-dates"><div><dt>{bn ? 'আবেদনের তারিখ' : 'Application date'}</dt><dd><JobDate stamp={card.appliedAt} bn={bn} /></dd></div>
      <div><dt>{bn ? 'সর্বশেষ উত্তর' : 'Last reply'}</dt><dd><JobDate stamp={card.lastReplyAt} bn={bn} /></dd></div>
      <div><dt>{bn ? 'সর্বশেষ চিঠি' : 'Latest activity'}</dt><dd><JobDate stamp={card.latestAt} bn={bn} /></dd></div></dl>
    <p className="jobs-why"><strong>{bn ? 'কেন দেখানো হচ্ছে: ' : 'Why it’s here: '}</strong>{reasons[card.reason][lang]}
      {card.stage === 'acknowledged' && card.reason !== 'receipt' && (bn ? ' আবেদন পৌঁছানো মানে চাকরি হওয়া নয়।' : ' Application received is not a hiring decision.')}
      {card.review && (bn ? ' ফলো-আপ রাখার আগে নিশ্চিত করুন যে এটি আপনার আবেদন।' : ' Confirm this is your application before setting a follow-up.')}</p>
    {card.history.length > 0 && <details className="jobs-history"><summary>{bn ? 'ধাপগুলোর ইতিহাস' : 'Stage history'}</summary>
      <ol>{card.history.map((item, i) => <li key={`${item.stage}:${i}`}><span>{stageNames[item.stage][lang]}</span><JobDate stamp={item.date} bn={bn} empty={bn ? 'তারিখ জানা নেই' : 'Date unknown'} /></li>)}</ol></details>}
    <details className="jobs-history jobs-messages" onToggle={e => { const open = e.currentTarget.open; setMessagesOpen(open); if (!open) setShown(5) }}>
      <summary>{bn ? 'সম্পর্কিত চিঠি' : 'Related messages'} <span>({card.messages.length.toLocaleString(bn ? 'bn-BD' : 'en-GB')})</span></summary>
      {messagesOpen && <><ol>{card.messages.slice(0,shown).map(m => <li key={m.id}><button type="button" className="post-text-btn" disabled={offline} onClick={() => onOpen(card,m.id)}>
        {m.sent ? (bn ? 'পাঠানো চিঠি' : 'Sent message') : (bn ? 'পাওয়া চিঠি' : 'Received message')} <JobDate stamp={m.date} bn={bn} full /> <ArrowUpRight size={14} aria-hidden="true" />
      </button></li>)}</ol>{card.messages.length > shown && <button type="button" className="post-text-btn" onClick={() => setShown(v => v + 5)}>{bn ? 'আরও পুরোনো চিঠি' : 'Show older messages'}</button>}</>}
    </details>
    <div className="jobs-actions"><button type="button" className="post-btn" disabled={offline || !source} onClick={() => onOpen(card)}><ArrowUpRight size={16} aria-hidden="true" />{bn ? 'মূল চিঠি খুলুন' : 'Open source'}</button>
      <button type="button" className="post-btn" aria-haspopup="dialog" onClick={() => show('edit')}><Pencil size={15} aria-hidden="true" />{edit}</button>
      {card.review ? <button type="button" className="post-btn post-btn--ink" onClick={() => save({ decision: 'track' })}>{bn ? 'আবেদন নিশ্চিত করুন' : 'Confirm application'}</button>
        : task ? <Link ref={taskLink} className="post-btn" href={`/tasks/?task=${encodeURIComponent(task)}`} prefetch={false}><Check size={16} aria-hidden="true" />{bn ? 'কাজটি খুলুন' : 'Open task'}</Link>
        : <button type="button" className="post-btn" aria-haspopup="dialog" onClick={() => show('remind')}><CalendarDays size={16} aria-hidden="true" />{follow}</button>}
      <button type="button" className="post-text-btn" aria-haspopup="dialog" onClick={() => show('dismiss')}>{bn ? 'বাদ দিন' : 'Dismiss'}</button>
    </div>
    {task && <p className="post-smallprint" role="status">{bn ? 'ফলো-আপ কাজটি রাখা হয়েছে। কোনো চিঠি পাঠানো হয়নি।' : 'Follow-up task saved. No mail was sent.'}</p>}
    {!dialog && error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
    {dialog && <PostDialog bn={bn} caption={email} title={dialog.action === 'edit' ? edit : dialog.action === 'remind' ? follow : (bn ? 'আবেদনটি বাদ দেবেন?' : 'Dismiss this application?')} onClose={() => show(null)}>
      <div className="post-dialog-pad jobs-dialog"><p className="jobs-context"><strong><bdi>{dialog.card.company || noCompany}</bdi></strong><span aria-hidden="true"> / </span><bdi>{dialog.card.role || noRole}</bdi></p>
        {dialog.action === 'edit' ? <EditForm card={dialog.card} bn={bn} save={save} cancel={() => show(null)} />
          : dialog.action === 'remind' ? <ReminderForm card={dialog.card} bn={bn} onRemind={onRemind} saved={id => { setTask(id); show(null) }} cancel={() => show(null)} />
          : <><p>{bn ? 'এই ডিভাইসে আবেদনটি তালিকা থেকে বাদ যাবে। মূল চিঠি বা সংরক্ষিত কাজ বদলাবে না।' : 'This removes the application from this tracker on this device. Its source mail and any saved tasks are not changed.'}</p>
            <div className="post-tool-row"><button type="button" className="post-btn" onClick={() => show(null)}>{bn ? 'বাতিল' : 'Cancel'}</button>
              <button type="button" className="post-btn post-btn--danger" onClick={() => save({ decision: 'dismiss' })}>{bn ? 'আবেদন বাদ দিন' : 'Dismiss application'}</button></div></>}
        {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
      </div></PostDialog>}
  </article>
}

function EditForm({ card, bn, save, cancel }: { card: JobCard; bn: boolean; save: (edit: JobEdit) => void; cancel: () => void }) {
  const [draft, setDraft] = useState(() => ({ company: card.company, role: card.role, stage: card.stage })), patch: JobEdit = {}
  // Do not turn untouched detected fields into permanent local overrides on the next sync.
  if (draft.company.trim() !== card.company) patch.company = draft.company.trim()
  if (draft.role.trim() !== card.role) patch.role = draft.role.trim()
  if (draft.stage && draft.stage !== card.stage) patch.stage = draft.stage
  const changed = Object.keys(patch).length > 0
  return <form className="jobs-form" autoComplete="off" onSubmit={e => { e.preventDefault(); if (changed) save(patch) }}>
    <p>{bn ? 'যে তথ্য জানা নেই তা খালি রাখুন। আপনার ঠিক করে দেওয়া ধাপ পরের সিঙ্কেও থাকবে। এই সংশোধনে Gmail বদলাবে না।' : 'Leave unknown details blank. A stage you set here stays in place after sync. These corrections do not change Gmail.'}</p>
    <label>{bn ? 'প্রতিষ্ঠান' : 'Company'}<input dir="auto" maxLength={160} value={draft.company} onChange={e => setDraft({ ...draft, company: e.target.value })} /></label>
    <label>{bn ? 'পদ' : 'Role'}<input dir="auto" maxLength={160} value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value })} /></label>
    <label>{bn ? 'ধাপ' : 'Stage'}<select value={draft.stage ?? ''} onChange={e => setDraft({ ...draft, stage: jobStages.find(s => s === e.target.value) ?? null })}>
      {!card.stage && <option value="">{bn ? 'ধাপ জানা নেই' : 'Stage unknown'}</option>}{jobStages.map(stage => <option key={stage} value={stage}>{stageNames[stage][bn ? 1 : 0]}</option>)}
    </select></label>
    <div className="post-tool-row"><button type="submit" className="post-btn post-btn--ink" disabled={!changed}>{bn ? 'পরিবর্তন রাখুন' : 'Save changes'}</button>
      <button type="button" className="post-btn" onClick={cancel}>{bn ? 'বাতিল' : 'Cancel'}</button></div>
  </form>
}

function ReminderForm({ bn, card, onRemind, saved, cancel }: Pick<Props, 'bn' | 'onRemind'> & { card: JobCard; saved: (id: string) => void; cancel: () => void }) {
  const [title, setTitle] = useState(bn ? 'চাকরির আবেদনের খোঁজ নিন' : 'Follow up on job application'), [keepLink, setKeepLink] = useState(false)
  const [error, setError] = useState(''), [due, setDue] = useState(() => offsetDay(todayISO(), 5)), approved = useRef(false)
  return <form className="jobs-form" autoComplete="off" onSubmit={e => {
    e.preventDefault()
    if (approved.current || !title.trim()) return
    const expected = offsetDay(todayISO(), 5)
    if (due !== expected) { setDue(expected); setError(bn ? 'দিন বদলেছে। নতুন তারিখটি দেখে আবার নিশ্চিত করুন।' : 'The day changed. Review the new date and confirm again.'); return }
    approved.current = true
    try { saved(onRemind(card, title.trim(), keepLink)) } catch (err) { approved.current = false; setError(localError(err, bn)) }
  }}>
    <p className="jobs-due"><CalendarDays size={19} aria-hidden="true" /><span>{bn ? 'আজ থেকে ৫ দিন পরে' : 'Five days from today'}<strong><time dateTime={`${due}T09:00`}>{dateFormats[bn ? 1 : 0].day.format(new Date(`${due}T09:00:00`))}{bn ? ', স্থানীয় সময় ০৯:০০' : ', 09:00 local time'}</time></strong></span></p>
    <p>{bn ? 'আপনি রাখলে নির্ধারিত দিনে কাজটি আজকের ডাকের “উত্তরের অপেক্ষায়” তালিকায় দেখা যাবে। কোনো চিঠি পাঠানো হবে না।' : 'When due, the saved task appears under Waiting for reply in Today’s mail. No email will be sent.'}</p>
    <label>{bn ? 'কাজের নাম' : 'Task title'}<input dir="auto" required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <label className="jobs-link-choice"><input type="checkbox" checked={keepLink} disabled={!card.messageId && !card.threadId} onChange={e => setKeepLink(e.target.checked)} />{bn ? 'এই ডিভাইসে কথোপকথনের লিংক রাখুন' : 'Keep a conversation link on this device'}</label>
    <p className="post-smallprint">{bn ? 'কাজের নাম ও সময় ব্যাকআপে থাকতে পারে। চিঠির লেখা বা Gmail লিংক ব্যাকআপে যায় না।' : 'The task title and schedule can go in backups. The email body and Gmail link do not.'}</p>
    {error && <p className="post-notice post-notice--error" role="alert">{error}</p>}
    <div className="post-tool-row"><button type="submit" className="post-btn post-btn--ink" disabled={!title.trim()}>{bn ? 'ফলো-আপ কাজ রাখুন' : 'Save follow-up task'}</button>
      <button type="button" className="post-btn" onClick={cancel}>{bn ? 'বাতিল' : 'Cancel'}</button></div>
  </form>
}
